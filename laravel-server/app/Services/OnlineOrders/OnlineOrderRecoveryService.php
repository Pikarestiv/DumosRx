<?php

namespace App\Services\OnlineOrders;

use App\Exceptions\OnlineOrderRefusal;
use App\Models\OnlineOrder;
use App\Models\Sale;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Crash recovery (online-order design 5.6). The server only hands out the stored snapshot; a till
 * writes it with the original ids, so a second copy is a resent insert and moves stock once.
 */
class OnlineOrderRecoveryService
{
    private const LIMIT = 50;

    /** @return Collection<int, OnlineOrder> */
    public function awaitingSale(string $storeId): Collection
    {
        return OnlineOrder::where('store_id', $storeId)
            ->where('order_status', 'fulfilled')
            ->whereNull('sale_recorded_at')
            ->whereNotNull('fulfilment_snapshot')
            ->orderBy('fulfilled_at')
            ->limit(self::LIMIT)
            ->get()
            ->each(fn (OnlineOrder $o) => $o->makeVisible('fulfilment_snapshot'));
    }

    public function recover(string $storeId, string $orderId, OnlineOrderActor $actor): array
    {
        $actor->authorize('manage_online_store');

        return $this->handOut($storeId, $orderId, $actor, function (OnlineOrder $order) use ($actor) {
            $order->forceFill([
                'recovered_by_user_id' => $actor->user->id,
                'recovered_device_id' => $actor->deviceId,
                'recovered_at' => now(),
            ])->save();

            return 'ONLINE_ORDER_SALE_RECOVERED';
        });
    }

    public function resume(string $storeId, string $orderId, OnlineOrderActor $actor): array
    {
        $deviceId = $actor->requireDevice();
        $actor->authorize('process_sales');

        return $this->handOut($storeId, $orderId, $actor, function (OnlineOrder $order) use ($deviceId) {
            if ($order->fulfilled_device_id !== $deviceId) {
                throw new OnlineOrderRefusal('wrong_device', 'Only the till that fulfilled this order can finish recording it. Ask a manager to recover it.', 403);
            }

            return 'ONLINE_ORDER_SALE_RESUMED';
        });
    }

    /** Called from the Sale created hook: a pushed sale for an order marks it recorded on every till. */
    public static function markRecorded(Sale $sale): void
    {
        if (! OnlineOrderColumns::exist()) {
            return;
        }

        $orderId = Str::startsWith((string) $sale->transaction_number, 'ONL-') ? substr($sale->transaction_number, 4) : null;

        OnlineOrder::whereNull('sale_recorded_at')->where('store_id', $sale->store_id)
            ->where(fn ($q) => $q->where('fulfilment_sale_id', $sale->id)->when($orderId, fn ($q) => $q->orWhere('id', $orderId)))
            ->update(['sale_recorded_at' => now()]);
    }

    /** Owner and managers hear once about each fulfilment whose sale never reached the cloud (D-30). */
    public function alertOrphans(): int
    {
        $alerted = 0;
        OnlineOrder::where('order_status', 'fulfilled')
            ->whereNull('sale_recorded_at')
            ->whereNull('orphan_notified_at')
            ->whereNotNull('fulfilled_at')
            ->where('fulfilled_at', '<', now()->subMinutes(OnlineOrder::ORPHAN_AFTER_MINUTES))
            ->with('store')
            ->limit(200)
            ->get()
            ->each(function (OnlineOrder $order) use (&$alerted) {
                $claimed = OnlineOrder::whereKey($order->id)->whereNull('orphan_notified_at')->update(['orphan_notified_at' => now()]) === 1;
                if (! $claimed || ! $order->store) {
                    return;
                }
                $label = $order->fulfilled_device_label ?: 'Unnamed device';
                OnlineOrderAudit::notifyManagers($order->store, $order->id, 'Online order sale not recorded',
                    "Online order #{$order->code()} was fulfilled on {$label} but its sale never reached the cloud. Recover it from Online Orders.");
                $alerted++;
            });

        return $alerted;
    }

    private function handOut(string $storeId, string $orderId, OnlineOrderActor $actor, callable $stamp): array
    {
        return DB::transaction(function () use ($storeId, $orderId, $actor, $stamp) {
            $order = OnlineOrder::where('store_id', $storeId)->where('id', $orderId)->lockForUpdate()->firstOrFail();

            if ($order->order_status !== 'fulfilled' || $order->fulfilment_snapshot === null) {
                throw new OnlineOrderRefusal('not_recoverable', 'This order has no fulfilment to recover.', 409);
            }
            if ($order->sale_recorded_at !== null) {
                throw new OnlineOrderRefusal('already_recorded', 'This sale already reached the cloud. Sync this till to see it.', 409);
            }

            $action = $stamp($order);
            OnlineOrderAudit::log($action, $order, $actor, ['sale_id' => $order->fulfilment_sale_id]);

            return ['order' => $order, 'snapshot' => $order->fulfilment_snapshot];
        });
    }
}
