<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;

/**
 * Runs "orders:auto-sale-loss" by itself, once a day, WITHOUT needing a cron
 * job / Windows Task Scheduler on the server.
 *
 * The first signed-in request of each day claims the day's run (Cache::add is
 * atomic, so only one request wins) and the work happens AFTER the response
 * has been built, in terminate(). Every later request that day costs one
 * cache lookup.
 */
class AutoSaleLossTrigger
{
    public function handle(Request $request, Closure $next)
    {
        $response = $next($request);

        // Only for signed-in users, and only the request that wins today's claim.
        if ($request->user() && Cache::add('auto_sale_loss_ran_' . now()->toDateString(), 1, now()->endOfDay())) {
            $request->attributes->set('run_auto_sale_loss', true);

            // Let the browser finish before the (short) job runs.
            if ($response instanceof JsonResponse && !$response->headers->has('Content-Length') && !headers_sent()) {
                ignore_user_abort(true);
                $body = $response->getContent();
                if ($body !== false) {
                    $response->headers->set('Content-Length', (string) strlen($body));
                }
            }
        }

        return $response;
    }

    public function terminate(Request $request, $response): void
    {
        if (!$request->attributes->get('run_auto_sale_loss')) {
            return;
        }

        try {
            Artisan::call('orders:auto-sale-loss');
            Log::info('AutoSaleLoss (auto-trigger): ' . trim(Artisan::output()));
        } catch (\Throwable $e) {
            Log::error('AutoSaleLoss (auto-trigger) failed: ' . $e->getMessage());
        }
    }
}