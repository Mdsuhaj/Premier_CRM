<?php

namespace App\Services;

use App\Models\AllocationBatchConsumption;
use App\Models\Order;
use App\Models\SaleOrderLine;
use App\Models\StockBatch;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;

/**
 * Sale Loss = ONLY the part of an order that was never allocated.
 *
 * Example: order of 10, 5 already allocated (and maybe already sent to ERP).
 *   - the 5 allocated/sent stay on the original order (its Quantity becomes 5)
 *   - the other 5 become a NEW order row (Code "<original>-SL") with
 *     Status = sale_loss, so the Sale Loss page / reports show exactly 5.
 *
 * Used by:
 *   - OrderController@close            (manual "Sale Loss" button)
 *   - orders:auto-sale-loss command    (automatic, after 3 months)
 */
class SaleLossService
{
    /**
     * What would stay and what would go to Sale Loss.
     *
     * $auto = true  -> allocations are NEVER cancelled: keep everything that
     *                  Checker has allocated, only the un-allocated balance goes.
     * $auto = false -> (manual button) if part of the order is already in ERP
     *                  and Checker then added an extra top-up that is still
     *                  waiting (not yet in ERP), that unsent top-up is released
     *                  and goes to Sale Loss with the balance.
     *
     * @return array{total:int, keep:int, remainder:int, allocated:int, sent:int}
     */
    public function plan(Order $order, bool $auto = false): array
    {
        $total = (int) $order->Quantity;
        $line = SaleOrderLine::where('CrmOrderId', $order->Id)->first();

        $allocated = $line ? (int) $line->USERPRIMARYQUANTITY : 0;
        $sent = $line ? (int) $line->CrmErpSentCases : 0;
        if ($line && $line->CrmErpStatus === 'erp_so_created' && $sent <= 0) {
            $sent = $allocated; // legacy row: everything allocated was sent
        }

        $keep = $auto
            ? max($sent, $allocated)
            : ($sent > 0 ? $sent : $allocated);
        $keep = max(0, min($keep, $total));

        return [
            'total'     => $total,
            'keep'      => $keep,
            'remainder' => $total - $keep,
            'allocated' => $allocated,
            'sent'      => $sent,
        ];
    }

    /**
     * Moves the balance of $order to Sale Loss.
     *
     * @return int quantity moved to Sale Loss (0 = nothing to move)
     */
    public function moveRemainder(Order $order, string $reason, string $by, bool $auto = false): int
    {
        $moved = 0;

        DB::transaction(function () use ($order, $reason, $by, $auto, &$moved) {
            // Lock the order so two runs (auto + manual, or two requests) can
            // never split the same balance twice.
            $fresh = Order::lockForUpdate()->find($order->Id);
            if (!$fresh || $fresh->Status === 'sale_loss') {
                return;
            }
            $order = $fresh;

            $plan = $this->plan($order, $auto);
            if ($plan['remainder'] <= 0) {
                return;
            }

            $lossInfo = [
                'SaleLossReason' => $reason,
                'SaleLossAt'     => now()->toIso8601String(),
                'SaleLossBy'     => $by,
                'SaleLossAuto'   => $auto,
            ];
            $details = is_array($order->OrderDetails) ? $order->OrderDetails : [];

            if ($plan['keep'] === 0) {
                // Nothing allocated at all -> the whole order is a sale loss.
                $line = SaleOrderLine::where('CrmOrderId', $order->Id)->first();
                if ($line) {
                    $this->releaseStock($line);
                    app(SaleOrderService::class)->removeForOrder((int) $order->Id);
                }
                $order->update([
                    'Status'       => 'sale_loss',
                    'OrderDetails' => array_merge($details, $lossInfo),
                ]);
                $moved = $plan['total'];
                return;
            }

            // Part of the order stays -> split.
            $line = SaleOrderLine::where('CrmOrderId', $order->Id)->first();
            if ($line && $plan['allocated'] > $plan['keep']) {
                $this->rollbackUnsentTopUp($line, $plan['keep']);
            }

            // ── 50 / 100-pcs split (Dhoti, Uniform Shirting, Uniform Suiting) ──
            // The kept order keeps what was allocated per bucket; Sale Loss gets
            // the remaining 50-pcs / 100-pcs cases.
            $isSplit = array_key_exists('Qty50', $details) || array_key_exists('Qty100', $details);
            $q50  = (int) ($details['Qty50'] ?? 0);
            $q100 = (int) ($details['Qty100'] ?? 0);
            $m50  = (float) ($details['Mtr50'] ?? 0);
            $m100 = (float) ($details['Mtr100'] ?? 0);
            $keep50 = 0;
            $keep100 = 0;
            if ($isSplit && $line) {
                $keep50  = min((int) $line->CrmAlloc50, $q50);
                $keep100 = min((int) $line->CrmAlloc100, $q100);
                // If an unsent top-up was rolled back, keep is smaller than the
                // allocation: trim the 100-pcs bucket first, then the 50-pcs one.
                $over = ($keep50 + $keep100) - $plan['keep'];
                if ($over > 0) {
                    $cut = min($over, $keep100);
                    $keep100 -= $cut;
                    $over -= $cut;
                }
                if ($over > 0) {
                    $keep50 = max(0, $keep50 - $over);
                }
                $line->forceFill(['CrmAlloc50' => $keep50, 'CrmAlloc100' => $keep100])->save();
            }

            $price = (float) $order->PricePerUnit;
            $disc  = (float) $order->DiscountPct;

            $lossDetails = $details;
            $keptDetails = $details;
            if ($isSplit) {
                $loss50  = max(0, $q50 - $keep50);
                $loss100 = max(0, $q100 - $keep100);
                $lossDetails['Qty50'] = $loss50;
                $lossDetails['Qty100'] = $loss100;
                $lossDetails['RequestedMtr'] = round($loss50 * $m50 + $loss100 * $m100, 2);

                $keptDetails['Qty50'] = $keep50;
                $keptDetails['Qty100'] = $keep100;
                $keptDetails['RequestedMtr'] = round($keep50 * $m50 + $keep100 * $m100, 2);
            }

            $loss = $order->replicate();
            $loss->Code        = $this->lossCode($order);
            $loss->Quantity    = $plan['remainder'];
            $loss->TotalAmount = round($plan['remainder'] * $price * (1 - $disc / 100), 2);
            $loss->AmountPaid  = 0;
            $loss->Status      = 'sale_loss';
            $loss->OrderDetails = array_merge($lossDetails, $lossInfo, [
                'SplitFromOrderId' => $order->Id,
                'SplitFromCode'    => $order->Code,
            ]);
            $loss->save();

            // The original order now only covers what is really allocated.
            // (Order::updated() re-syncs ORIGINALUSERPRIMARYQUANTITY on the line.)
            $order->Quantity    = $plan['keep'];
            $order->TotalAmount = round($plan['keep'] * $price * (1 - $disc / 100), 2);
            $order->OrderDetails = $keptDetails;
            $order->save();

            $moved = $plan['remainder'];
        });

        if ($moved > 0) {
            Cache::forget('available_stock_summary');
        }

        return $moved;
    }

    /** Put back every batch quantity this line reserved. */
    private function releaseStock(SaleOrderLine $line): void
    {
        foreach (AllocationBatchConsumption::where('SaleOrderLineId', $line->Id)->get() as $c) {
            StockBatch::where('Id', $c->BatchId)->increment('RemainingQty', $c->ConsumedQty);
        }
        AllocationBatchConsumption::where('SaleOrderLineId', $line->Id)->delete();
    }

    /**
     * Part of the order is already in ERP ($keep cases) and Checker added a
     * top-up that has NOT been sent. Cancel only that top-up: the line goes
     * back to exactly what ERP already has, and its stock reservation shrinks
     * to match.
     */
    private function rollbackUnsentTopUp(SaleOrderLine $line, int $keep): void
    {
        $this->releaseStock($line);

        $sentMtr = (float) $line->CrmErpSentQty;
        $line->forceFill([
            'USERPRIMARYQUANTITY'   => $keep,
            'BASEPRIMARYQUANTITY'   => $keep,
            'CrmTotalMtrQty'        => $sentMtr > 0 ? $sentMtr : $line->CrmTotalMtrQty,
            'CrmErpStatus'          => 'erp_so_created',
            'CrmErpTransferredAt'   => $line->CrmErpTransferredAt ?? now(),
            'CrmAllocationStatus'   => 'approved',
        ])->save();

        // Re-reserve stock for the quantity that stays.
        $needed = $keep;
        $batches = StockBatch::where('ProductId', $line->CrmProductId)
            ->where('RemainingQty', '>', 0)
            ->orderBy('ReceivedAt')
            ->lockForUpdate()
            ->get();
        foreach ($batches as $batch) {
            if ($needed <= 0) {
                break;
            }
            $take = min($needed, $batch->RemainingQty);
            if ($take <= 0) {
                continue;
            }
            $batch->decrement('RemainingQty', $take);
            AllocationBatchConsumption::create([
                'SaleOrderLineId' => $line->Id,
                'BatchId'         => $batch->Id,
                'ConsumedQty'     => $take,
            ]);
            $needed -= $take;
        }
    }

    /** "<code>-SL", "<code>-SL2", ... — Orders.Code is unique. */
    private function lossCode(Order $order): string
    {
        $base = $order->Code . '-SL';
        $code = $base;
        $n = 2;
        while (Order::where('Code', $code)->exists()) {
            $code = $base . $n++;
        }
        return $code;
    }
}