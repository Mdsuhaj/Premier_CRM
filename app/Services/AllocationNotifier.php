<?php

namespace App\Services;

use App\Models\AppNotification;
use App\Models\Customer;
use App\Models\Order;
use App\Models\User;
use Illuminate\Support\Facades\Log;

/**
 * One place that decides WHO gets an in-app notification (the bell in the
 * top bar) for every allocation event, and WHAT it says.
 *
 * Events                      Customer  Maker  Checker  Approver
 *  fully / partially allocated    yes      yes      -        yes
 *  stock shortage                 yes      yes     yes       yes
 *  allocation approved            yes      yes     yes        -
 *  allocation rejected            yes      yes     yes        -
 *  ERP sales order created        yes      yes     yes       yes
 *  allocation cancelled           yes      yes     yes        -
 *
 * Notifications never block the real action: any failure is logged only.
 * Identical (user + order + type + message) notifications are not repeated,
 * so re-saving an unchanged allocation board does not spam anyone.
 */
class AllocationNotifier
{
    /** Per-request caches so a batch of orders does not repeat the same user queries. */
    private ?array $adminIdsCache = null;
    private ?array $systemAdminIdsCache = null;
    private $endUsersCache = null;

    /** Fully / partially allocated / stock shortage, decided from the numbers. */
    public function allocated(Order $order, int $allocatedQty, ?User $actor = null, ?int $availableStock = null): void
    {
        $requested = (int) $order->Quantity;
        $code = $order->Code;

        if ($allocatedQty <= 0) {
            $this->shortage($order, $actor, $availableStock);
            return;
        }

        if ($allocatedQty >= $requested) {
            $this->send(
                $order,
                'allocation_full',
                'Order fully allocated',
                "Order {$code} is fully allocated ({$allocatedQty} of {$requested}).",
                $this->customerUser($order),
                $this->endUsers($order),
                $this->systemAdmins()
            );
            return;
        }

        $balance = $requested - $allocatedQty;
        $this->send(
            $order,
            'allocation_partial',
            'Order partially allocated',
            "Order {$code} is partially allocated: {$allocatedQty} of {$requested}. Balance {$balance} is waiting for stock.",
            $this->customerUser($order),
            $this->endUsers($order),
            $this->systemAdmins()
        );
    }

    public function shortage(Order $order, ?User $actor = null, ?int $availableStock = null): void
    {
        $requested = (int) $order->Quantity;
        $stockText = $availableStock !== null ? " Available stock: {$availableStock}." : '';
        $this->send(
            $order,
            'stock_shortage',
            'Stock shortage',
            "Order {$order->Code} cannot be allocated: not enough stock for {$requested}.{$stockText}",
            $this->customerUser($order),
            $this->endUsers($order),
            $this->admins($order, $actor),
            $this->systemAdmins()
        );
    }

    public function decided(Order $order, string $status, ?User $actor = null): void
    {
        $approved = $status === 'approved';
        $this->send(
            $order,
            $approved ? 'allocation_approved' : 'allocation_rejected',
            $approved ? 'Allocation approved' : 'Allocation rejected',
            $approved
            ? "The allocation for order {$order->Code} was approved and will move to ERP."
            : "The allocation for order {$order->Code} was rejected.",
            $this->customerUser($order),
            $this->endUsers($order),
            $this->admins($order, $actor)
        );
    }

    public function erpCreated(Order $order, ?User $actor = null): void
    {
        $this->send(
            $order,
            'erp_created',
            'ERP sales order created',
            "Order {$order->Code} has been transferred to ERP and sales order created.",
            $this->customerUser($order),
            $this->endUsers($order),
            $this->admins($order, $actor),
            $this->systemAdmins()
        );
    }

    public function cancelled(Order $order, ?User $actor = null): void
    {
        $this->send(
            $order,
            'allocation_cancelled',
            'Order removed from sales order',
            "Order {$order->Code} was removed from the sales order.",
            $this->customerUser($order),
            $this->endUsers($order),
            $this->admins($order, $actor)
        );
    }

    // ── recipients ────────────────────────────────────────────────

    private function customerUser(Order $order): array
    {
        $customer = $order->customer ?? Customer::find($order->CustomerId);
        return $customer && $customer->UserId ? [(int) $customer->UserId] : [];
    }

    /** Makers covering the customer's Taluk, plus whoever created the order if they are an end user. */
    private function endUsers(Order $order): array
    {
        $customer = $order->customer ?? Customer::find($order->CustomerId);
        $ids = [];

        if ($customer && $customer->Taluk) {
            $this->endUsersCache ??= User::where('role', 'maker')->get();   // loaded once per request
            foreach ($this->endUsersCache as $u) {
                if (in_array($customer->Taluk, (array) $u->taluk, true)) {
                    $ids[] = (int) $u->id;
                }
            }
        }

        if ($order->CreatedBy) {
            $creator = User::find($order->CreatedBy);
            if ($creator && $creator->role === 'maker') {
                $ids[] = (int) $creator->id;
            }
        }

        return $ids;
    }

    /** The Checker who allocated (the actor, if admin) and Checkers covering the customer's District. */
    // private function admins(Order $order, ?User $actor): array
    // {
    //     $ids = [];
    //     if ($actor && $actor->role === 'checker') {
    //         $ids[] = (int) $actor->id;
    //     }

    //     $customer = $order->customer ?? Customer::find($order->CustomerId);
    //     if ($customer && $customer->District) {
    //         foreach (User::where('role', 'checker')->get() as $u) {
    //             if (in_array($customer->District, (array) $u->district, true)) {
    //                 $ids[] = (int) $u->id;
    //             }
    //         }
    //     }

    //     // Last-line fallback so an order never goes un-notified on the admin side.
    //     if (empty($ids)) {
    //         $ids = User::where('role', 'checker')->pluck('id')->map(fn ($v) => (int) $v)->all();
    //     }

    //     return $ids;
    // }

    /** Every Checker is notified: the same 1-2 admins allot orders for all districts. */
    private function admins(Order $order, ?User $actor): array
    {
        return $this->adminIdsCache ??= User::where('role', 'checker')->pluck('id')->map(fn($v) => (int) $v)->all();
    }

    private function systemAdmins(): array
    {
        return $this->systemAdminIdsCache ??= User::where('role', 'approver')->pluck('id')->map(fn($v) => (int) $v)->all();
    }

    // ── delivery ──────────────────────────────────────────────────

    private function send(Order $order, string $type, string $title, string $message, array ...$groups): void
    {
        try {
            $userIds = array_unique(array_merge(...$groups));

            if (empty($userIds)) {
                return;
            }

            // One query for "who already got this", instead of one per user.
            $alreadyIds = AppNotification::where('OrderId', $order->Id)
                ->where('Type', $type)
                ->where('Message', $message)
                ->whereIn('UserId', $userIds)
                ->pluck('UserId')
                ->map(fn($v) => (int) $v)
                ->all();

            foreach ($userIds as $userId) {
                if (in_array((int) $userId, $alreadyIds, true)) {
                    continue;
                }
                AppNotification::send($userId, $type, $title, $message, (int) $order->Id);
            }
        } catch (\Throwable $e) {
            Log::warning('Allocation notification failed', [
                'orderId' => $order->Id ?? null,
                'type' => $type,
                'error' => $e->getMessage(),
            ]);
        }
    }
}