<?php

namespace App\Services\Units;

use App\Models\OnlineOrder;
use App\Services\OnlineOrders\OnlineOrderColumns;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/** Server-side device availability (device-tracking design 4.4 and 6.8.3). Derived on read, never stored. */
class UnitAvailability
{
    private ?bool $movementsSoftDelete = null;

    private static ?bool $enabled = null;

    private static ?bool $allocations = null;

    public static function allocationsEnabled(): bool
    {
        return self::$allocations ??= Schema::hasTable('online_order_unit_allocations');
    }

    /** @return array<string, object> unit id => {online_order_id, online_order_item_id, product_id, claimed_by_user_id, claimed_device_label}, live claims only */
    public function liveAllocations(string $storeId, ?string $exceptOrderId = null, bool $locking = false): array
    {
        if (! self::allocationsEnabled() || ! OnlineOrderColumns::exist()) {
            return [];
        }

        return DB::table('online_order_unit_allocations as a')
            ->join('online_orders as o', 'o.id', '=', 'a.online_order_id')
            ->leftJoin('online_order_items as i', 'i.id', '=', 'a.online_order_item_id')
            ->where('o.store_id', $storeId)->where('o.order_status', 'pending')
            ->whereColumn('o.claim_token', 'a.claim_token')->where('o.claim_expires_at', '>=', now())
            ->when($exceptOrderId, fn ($q) => $q->where('o.id', '!=', $exceptOrderId))
            ->when($locking, fn ($q) => $q->sharedLock())
            ->get(['a.inventory_unit_id', 'a.online_order_id', 'a.online_order_item_id', 'i.product_id', 'o.claimed_by_user_id', 'o.claimed_device_label'])
            ->keyBy('inventory_unit_id')->all();
    }

    /** Lets the storefront run before the device migration (rollout step 0). */
    public static function enabled(): bool
    {
        return self::$enabled ??= Schema::hasColumn('products', 'unit_tracking');
    }

    /** @return list<string> live, verified devices of this product in this store */
    public function liveVerifiedIds(string $storeId, string $productId): array
    {
        $this->movementsSoftDelete ??= Schema::hasColumn('stock_movements', 'deleted_at');
        $movementSum = DB::table('stock_movements')->selectRaw('COALESCE(SUM(quantity), 0)')
            ->whereColumn('stock_movements.inventory_unit_id', 'inventory_units.id')
            ->when($this->movementsSoftDelete, fn ($q) => $q->whereNull('stock_movements.deleted_at'));

        return DB::table('inventory_units')
            ->where('store_id', $storeId)->where('product_id', $productId)
            ->whereNull('deleted_at')->where('identity_status', 'verified')
            ->whereNotExists(fn ($q) => $q->from('inventory_units as heir')->whereColumn('heir.source_unit_id', 'inventory_units.id')->whereNull('heir.deleted_at'))
            ->whereRaw('1 + ('.$movementSum->toSql().') >= 1', $movementSum->getBindings())
            ->pluck('id')->all();
    }

    public function hasUnattributedShortfall(string $storeId, string $productId): bool
    {
        return DB::table('stock_movements')->where('store_id', $storeId)->where('product_id', $productId)
            ->where('status', 'needs_attribution')->exists();
    }

    /** @return array<string, string> unit id => order id, for devices in a fulfilled order whose sale is not recorded yet */
    public function heldBySnapshots(string $storeId, ?string $exceptOrderId = null, bool $locking = false): array
    {
        if (! OnlineOrderColumns::exist()) {
            return [];
        }
        $held = [];
        OnlineOrder::where('store_id', $storeId)->where('order_status', 'fulfilled')->whereNull('sale_recorded_at')
            ->whereNotNull('fulfilment_snapshot')->when($exceptOrderId, fn ($q) => $q->where('id', '!=', $exceptOrderId))
            ->when($locking, fn ($q) => $q->sharedLock())
            ->select(['id', 'fulfilment_snapshot'])
            ->chunkById(100, function ($orders) use (&$held) {
                foreach ($orders as $order) {
                    foreach ($order->fulfilment_snapshot['stock_movements'] ?? [] as $movement) {
                        if (is_string($movement['inventory_unit_id'] ?? null)) {
                            $held[$movement['inventory_unit_id']] = $order->id;
                        }
                    }
                }
            });

        return $held;
    }

    /** Device side of the storefront formula: available devices minus pending demand with no allocation yet. */
    public function deviceSide(string $storeId, string $productId, float $pendingDemand): float
    {
        $allocated = $this->liveAllocations($storeId);
        $allocatedHere = count(array_filter($allocated, fn ($a) => $a->product_id === $productId));
        $unallocatedDemand = max(0, $pendingDemand - $allocatedHere);
        if ($this->hasUnattributedShortfall($storeId, $productId)) {
            return 0 - $unallocatedDemand;
        }
        $held = $this->heldBySnapshots($storeId);
        $available = array_filter($this->liveVerifiedIds($storeId, $productId), fn ($id) => ! isset($held[$id]) && ! isset($allocated[$id]));

        return count($available) - $unallocatedDemand;
    }
}
