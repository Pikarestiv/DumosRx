<?php

namespace App\Services\OnlineOrders;

use App\Exceptions\OnlineOrderRefusal;
use App\Models\InventoryUnit;
use App\Models\InventoryUnitConflict;
use App\Models\OnlineOrder;
use App\Models\OnlineOrderUnitAllocation;
use App\Models\Product;
use Illuminate\Support\Facades\DB;

/**
 * `claim/allocate` (online-order design 5.4, device-tracking design 6.8 and 6.8.1): replaces this order's
 * device set under its live claim, all or nothing. Allocations never extend the lease and are never stored
 * as void: they stop counting the moment the token changes, the lease lapses or the order leaves pending.
 */
class UnitAllocationService
{
    private const PICKED_BY = ['scan', 'typed', 'list'];

    public function __construct(
        private readonly OnlineOrderClaimService $claims,
        private readonly FulfilmentDeviceValidator $devices,
    ) {}

    /** @param list<array{online_order_item_id: string, inventory_unit_id: string, picked_by?: string}> $units */
    public function allocate(string $storeId, string $orderId, string $token, array $units, OnlineOrderActor $actor): array
    {
        return DB::transaction(function () use ($storeId, $orderId, $token, $units, $actor) {
            $order = $this->claims->lock($storeId, $orderId);
            $this->claims->assertPending($order);
            $this->claims->assertToken($order, $token);
            $order->load('items');

            $items = $order->items->keyBy('id');
            $tracked = Product::whereIn('id', $order->items->pluck('product_id'))->whereNotNull('unit_tracking')->pluck('id')->all();
            $ids = array_column($units, 'inventory_unit_id');
            if (count($ids) !== count(array_unique($ids))) {
                throw new OnlineOrderRefusal('invalid_allocation', 'A device was picked twice.', 422);
            }
            $perLine = [];
            foreach ($units as $u) {
                $item = $items->get($u['online_order_item_id']);
                if (! $item || ! in_array($item->product_id, $tracked, true) || ! in_array($u['picked_by'] ?? 'list', self::PICKED_BY, true)) {
                    throw new OnlineOrderRefusal('invalid_allocation', 'A device names a line of this order that does not take devices.', 422);
                }
                $perLine[$item->id] = ($perLine[$item->id] ?? 0) + 1;
                if ($perLine[$item->id] > (int) $item->quantity) {
                    throw new OnlineOrderRefusal('invalid_allocation', 'More devices than the line ordered.', 422);
                }
            }

            sort($ids);
            $locked = InventoryUnit::whereIn('id', $ids)->orderBy('id')->lockForUpdate()->get()->keyBy('id');
            $held = $this->devices->heldElsewhere($order);
            foreach ($units as $u) {
                $unit = $locked->get($u['inventory_unit_id']);
                $item = $items->get($u['online_order_item_id']);
                if (! $unit || $unit->store_id !== $order->store_id || $unit->product_id !== $item->product_id) {
                    throw new OnlineOrderRefusal('invalid_allocation', 'A device is not this line\'s product in this store.', 422);
                }
                $this->devices->checkState($unit, $order, ['picked_by' => $u['picked_by'] ?? 'list'], $held);
            }

            $previous = OnlineOrderUnitAllocation::where('online_order_id', $order->id)->where('claim_token', $token)->pluck('inventory_unit_id')->all();
            OnlineOrderUnitAllocation::where('online_order_id', $order->id)->delete();
            foreach ($units as $u) {
                OnlineOrderUnitAllocation::create([
                    'online_order_id' => $order->id, 'online_order_item_id' => $u['online_order_item_id'],
                    'inventory_unit_id' => $u['inventory_unit_id'], 'claim_token' => $token, 'picked_by' => $u['picked_by'] ?? 'list',
                ]);
            }
            $this->resolveReservationConflicts($order, array_diff($previous, $ids), $actor, 'reallocated');
            OnlineOrderAudit::log('ONLINE_ORDER_DEVICES_ALLOCATED', $order, $actor, ['inventory_unit_ids' => $ids, 'released_unit_ids' => array_values(array_diff($previous, $ids))]);

            return $ids;
        });
    }

    /** Closes reservation conflicts for devices this order no longer holds, with who resolved them. */
    public function resolveReservationConflicts(OnlineOrder $order, array $unitIds, ?OnlineOrderActor $actor, string $resolution): void
    {
        if ($unitIds === []) {
            return;
        }
        InventoryUnitConflict::where('type', ReservationConflicts::TYPE)->whereNull('resolved_at')
            ->whereIn('open_key', array_map(fn ($id) => ReservationConflicts::openKey($id, $order->id), $unitIds))
            ->get()->each(fn (InventoryUnitConflict $c) => $c->forceFill([
                'resolved_at' => now(), 'resolution' => $resolution, 'open_key' => null,
                'resolved_by_user_id' => $actor?->user->id, 'resolved_device_id' => $actor?->deviceId, 'resolved_device_label' => $actor?->deviceLabel,
            ])->save());
    }
}
