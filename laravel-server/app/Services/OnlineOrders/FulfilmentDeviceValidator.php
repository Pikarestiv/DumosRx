<?php

namespace App\Services\OnlineOrders;

use App\Exceptions\OnlineOrderRefusal;
use App\Models\InventoryUnit;
use App\Models\OnlineOrder;
use App\Models\Product;
use App\Models\User;
use App\Services\Units\UnitAvailability;
use App\Services\Units\UnitStock;
use Illuminate\Database\Eloquent\Collection;

/**
 * Device lines in a `complete` snapshot (online-order design 5.3, device-tracking design 6.8):
 * a structural 422, then a 409 `unit_unavailable` per device, under locks on each unit in id order.
 */
class FulfilmentDeviceValidator
{
    private const PICKED_BY = ['scan', 'typed', 'list'];

    public function __construct(private readonly UnitStock $stock, private readonly UnitAvailability $availability) {}

    /**
     * Locks the named devices in id order. Callers run this straight after the order lock and before any plain
     * read, because MySQL's repeatable-read snapshot starts at the transaction's first plain read: locking first
     * means a racing allocate or complete that held these devices has committed before our snapshot is taken.
     *
     * @param  iterable<mixed>  $ids
     * @return Collection<string, InventoryUnit>
     */
    public function lockUnits(iterable $ids): Collection
    {
        $ids = collect($ids)->filter(fn ($id) => is_string($id) && $id !== '')->unique()->sort()->values();
        if ($ids->isEmpty() || ! UnitAvailability::enabled()) {
            return new Collection;
        }

        return InventoryUnit::whereIn('id', $ids)->orderBy('id')->lockForUpdate()->get()->keyBy('id');
    }

    /** @return list<mixed> device ids named by a raw snapshot's movements */
    public static function snapshotUnitIds(mixed $snapshot): array
    {
        $movements = is_array($snapshot) && is_array($snapshot['stock_movements'] ?? null) ? $snapshot['stock_movements'] : [];

        return array_values(array_filter(array_map(fn ($m) => is_array($m) ? ($m['inventory_unit_id'] ?? null) : null, $movements)));
    }

    /** @param Collection<string, InventoryUnit>|null $locked devices already locked by lockUnits() */
    public function validate(OnlineOrder $order, array $snapshot, OnlineOrderActor $actor, ?Collection $locked = null): void
    {
        if (! UnitAvailability::enabled()) {
            return;
        }
        $tracked = Product::whereIn('id', $order->items->pluck('product_id'))->whereNotNull('unit_tracking')->pluck('id')->all();
        $picks = collect($snapshot['device_picks'] ?? [])->keyBy('inventory_unit_id');
        $unitMovements = collect($snapshot['stock_movements'])->filter(fn ($m) => ! empty($m['inventory_unit_id']));
        if ($tracked === [] && $unitMovements->isEmpty()) {
            return;
        }

        foreach ($tracked as $productId) {
            $expected = (int) $order->items->where('product_id', $productId)->sum('quantity');
            $named = $unitMovements->where('product_id', $productId);
            if ($named->count() !== $expected || $named->pluck('inventory_unit_id')->unique()->count() !== $expected
                || $named->contains(fn ($m) => (int) $m['quantity'] !== -1 || ($m['movement_type'] ?? null) !== 'sale')) {
                $this->refuse('Each device line needs exactly one sale movement per device, with no device repeated.');
            }
        }

        $ids = $unitMovements->pluck('inventory_unit_id')->unique()->sort()->values();
        $units = $locked ?? $this->lockUnits($ids);
        $held = $this->heldElsewhere($order);
        $mine = $this->allocatedTo($order);
        if ($mine !== [] && $ids->all() !== $mine) {
            throw new OnlineOrderRefusal('unit_unavailable', 'The devices in the sale are not the ones held for this order. Pick them again.', 409);
        }

        foreach ($unitMovements as $movement) {
            $unit = $units->get($movement['inventory_unit_id']);
            if (! $unit || $unit->store_id !== $order->store_id || $unit->product_id !== ($movement['product_id'] ?? null) || ! in_array($unit->product_id, $tracked, true)) {
                $this->refuse('A device in the sale is not this order\'s product in this store.');
            }
            $pick = $picks->get($unit->id);
            $this->checkPick($pick, $order, $actor, $unit);
            $this->checkState($unit, $order, $pick, $held);
        }
    }

    private function checkPick(?array $pick, OnlineOrder $order, OnlineOrderActor $actor, InventoryUnit $unit): void
    {
        if (! $pick || ! in_array($pick['picked_by'] ?? null, self::PICKED_BY, true)) {
            $this->refuse('Each device needs a pick record saying how it was picked.');
        }
        if ($pick['picked_by'] !== 'typed') {
            return;
        }
        if (! OnlineOrderActor::isTillAccount($actor->tokenUser, $actor->store)) {
            $this->refuse('A typed IMEI or serial can only be confirmed on a till signed in with the store account. Scan the device instead.');
        }
        $confirmer = isset($pick['confirmed_by_user_id']) ? User::find($pick['confirmed_by_user_id']) : null;
        $packer = $order->claimed_by_user_id ?? $actor->user->id;
        $belongs = $confirmer && ($confirmer->id === $actor->store->user_id || $confirmer->store_id === $order->store_id);
        if (! $belongs || $confirmer->id === $packer || ! ($confirmer->id === $actor->store->user_id || OnlineOrderActor::holds($confirmer, 'manage_online_store'))) {
            $this->refuse('A typed IMEI or serial needs a manager, other than the packer, to confirm it.');
        }
        OnlineOrderAudit::log('ONLINE_ORDER_DEVICE_TYPED_ENTRY', $order, $actor, ['inventory_unit_id' => $unit->id, 'packer_user_id' => $packer, 'confirmed_by_user_id' => $confirmer->id]);
    }

    /** Devices another order holds: allocated under its live claim, or in its fulfilled snapshot whose sale is not recorded. */
    public function heldElsewhere(OnlineOrder $order): array
    {
        return $this->availability->heldBySnapshots($order->store_id, $order->id, true)
            + array_map(fn () => 'allocated', $this->availability->liveAllocations($order->store_id, $order->id, true));
    }

    /** @return list<string> this order's devices under its live claim, sorted */
    public function allocatedTo(OnlineOrder $order): array
    {
        if (! UnitAvailability::allocationsEnabled() || ! $order->hasLiveClaim()) {
            return [];
        }

        return \App\Models\OnlineOrderUnitAllocation::where('online_order_id', $order->id)->where('claim_token', $order->claim_token)
            ->orderBy('inventory_unit_id')->pluck('inventory_unit_id')->all();
    }

    public function checkState(InventoryUnit $unit, OnlineOrder $order, ?array $pick, array $held): void
    {
        $name = $unit->imei_1 ? "IMEI {$unit->imei_1}" : "S/N {$unit->serial_number}";
        $reason = match (true) {
            $unit->identity_status !== 'verified' => 'is waiting for the cloud check or under review',
            ! $this->stock->isLive($unit) => 'is no longer in stock',
            ($held[$unit->id] ?? null) === 'allocated' => 'is being packed for another online order',
            isset($held[$unit->id]) => 'is in another online order that was already fulfilled',
            ($pick['picked_by'] ?? null) !== 'scan' && $this->availability->hasUnattributedShortfall($order->store_id, $unit->product_id) => 'was not confirmed at the last count; scan it to sell',
            default => null,
        };
        if ($reason !== null) {
            throw new OnlineOrderRefusal('unit_unavailable', "{$name} ({$unit->product?->name}) {$reason}. Pick another device.", 409, ['inventory_unit_id' => $unit->id]);
        }
    }

    private function refuse(string $message): never
    {
        throw new OnlineOrderRefusal('invalid_snapshot', $message, 422);
    }
}
