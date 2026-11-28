<?php

namespace App\Console\Commands;

use App\Models\Order;
use App\Models\SaleOrderLine;
use App\Services\SaleLossService;
use Illuminate\Console\Command;

/**
 * Checker side: 3 months after an order was submitted, whatever Checker never
 * allocated moves to Sale Loss automatically.
 *
 *   ordered 10, Checker allocated 4  -> the 4 stay, the other 6 become Sale Loss
 *   ordered 10, nothing allocated  -> all 10 become Sale Loss
 *   ordered 10, all 10 allocated   -> untouched
 *
 * Allocations are never cancelled by this command. Run daily (see
 * routes/console.php), or by hand:  php artisan orders:auto-sale-loss --dry-run
 */
class AutoSaleLoss extends Command
{
    protected $signature = 'orders:auto-sale-loss {--months=3 : Age (in months) after which the balance becomes Sale Loss} {--dry-run : Only list what would move}';
    protected $description = 'Move the un-allocated balance of orders older than 3 months to Sale Loss.';

    private const CLOSED = ['dispatched', 'delivered', 'sale_loss', 'saleloss', 'lost', 'rejected', 'declined', 'cancelled'];

    public function handle(SaleLossService $svc): int
    {
        $cutoff = now()->subMonths((int) $this->option('months'));
        $dry = (bool) $this->option('dry-run');

        // Only orders that are on the Marketing Review board (have a staged line).
        $orderIds = SaleOrderLine::whereNotNull('CrmOrderId')->pluck('CrmOrderId');

        $orders = Order::whereIn('Id', $orderIds)
            ->whereNotIn('Status', self::CLOSED)
            ->where('CreatedAt', '<=', $cutoff)
            ->get();

        $orderCount = 0;
        $qtyTotal = 0;

        foreach ($orders as $o) {
            $plan = $svc->plan($o, true);
            if ($plan['remainder'] <= 0) {
                continue; // fully allocated
            }

            if ($dry) {
                $this->line("{$o->Code}: would move {$plan['remainder']} of {$plan['total']} to Sale Loss");
                $orderCount++;
                $qtyTotal += $plan['remainder'];
                continue;
            }

            $moved = $svc->moveRemainder($o, 'Auto Sale Loss: balance not allocated within ' . $this->option('months') . ' months', 'System (auto)', true);
            if ($moved > 0) {
                $orderCount++;
                $qtyTotal += $moved;
            }
        }

        $this->info(($dry ? '[dry-run] ' : '') . "{$orderCount} order(s), {$qtyTotal} qty moved to Sale Loss.");
        return self::SUCCESS;
    }
}