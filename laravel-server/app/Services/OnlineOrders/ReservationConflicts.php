<?php

namespace App\Services\OnlineOrders;

use App\Models\InventoryUnit;
use App\Models\InventoryUnitConflict;
use App\Models\Notification;
use App\Models\OnlineOrder;
use App\Models\Store;
use App\Services\Units\UnitAvailability;
use App\Services\Units\UnitStock;

/**
 * A device held for an online order left stock through another sale, usually an offline POS sale that
 * could not see the reservation (DEC-026, device-tracking design 1.2). The POS sale is kept; the order's
 * holder and managers are told to pick another device. The incident closes when the order drops the device
 * (`reallocated`), or when the order is fulfilled or cancelled (`order_closed`). Nothing is undone.
 */
class ReservationConflicts
{
    public const TYPE = 'reservation';

    public function __construct(private readonly UnitAvailability $availability, private readonly UnitStock $stock) {}

    public static function openKey(string $unitId, string $orderId): string
    {
        return "reservation|{$unitId}|{$orderId}";
    }

    public function check(InventoryUnit $unit): void
    {
        if (! $unit->store_id || $this->stock->isLive($unit)) {
            return;
        }
        $allocation = $this->availability->liveAllocations($unit->store_id)[$unit->id] ?? null;
        if (! $allocation) {
            return;
        }
        $store = Store::find($unit->store_id);
        $order = OnlineOrder::find($allocation->online_order_id);
        if (! $store || ! $order) {
            return;
        }
        $conflict = InventoryUnitConflict::firstOrCreate(['open_key' => self::openKey($unit->id, $order->id)], [
            'owner_user_id' => $store->user_id, 'type' => self::TYPE, 'kind' => 'order', 'value' => $order->id,
            'holder_unit_id' => $unit->id, 'sale_ids' => $this->stock->saleIds($unit->id), 'detected_at' => now(),
        ]);
        if (! $conflict->wasRecentlyCreated) {
            return;
        }
        $label = $unit->imei_1 ? "IMEI {$unit->imei_1}" : "S/N {$unit->serial_number}";
        $message = "{$label} was being packed for online order #{$order->code()} on ".($allocation->claimed_device_label ?: 'Unnamed device')
            .' but was sold at the till first. Both stay recorded: pick another device for the order.';
        $recipients = OnlineOrderAudit::managerIds($store)->push($allocation->claimed_by_user_id)->filter()->unique();
        Notification::bulkCreateFor($recipients, [
            'title' => 'Reserved device sold at the till', 'message' => $message, 'type' => 'online_order',
            'store_id' => $store->id, 'online_order_id' => $order->id,
        ]);
    }

    public static function closeForOrder(string $orderId, ?OnlineOrderActor $actor): void
    {
        InventoryUnitConflict::where('type', self::TYPE)->where('value', $orderId)->whereNull('resolved_at')->get()
            ->each(fn (InventoryUnitConflict $c) => $c->forceFill([
                'resolved_at' => now(), 'resolution' => 'order_closed', 'open_key' => null,
                'resolved_by_user_id' => $actor?->user->id, 'resolved_device_id' => $actor?->deviceId, 'resolved_device_label' => $actor?->deviceLabel,
            ])->save());
    }
}
