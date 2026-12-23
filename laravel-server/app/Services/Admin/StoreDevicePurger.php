<?php

namespace App\Services\Admin;

use App\Services\Units\UnitIdentifiers;
use App\Services\Units\UnitIdentityService;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Server-only device rows are keyed by owner or order, not store, so a store purge removes its share by hand
 * and then re-settles every identifier its devices held: a device at a surviving branch that was in conflict
 * with a purged one becomes the holder again (device-tracking design 6.9).
 */
class StoreDevicePurger
{
    public function __construct(private readonly UnitIdentityService $identity) {}

    /** @return list<array{0: string, 1: string}> [kind, value] keys the store's devices claim */
    public function keysOf(string $storeId): array
    {
        if (! Schema::hasTable('inventory_units')) {
            return [];
        }
        $keys = [];
        foreach (DB::table('inventory_units')->where('store_id', $storeId)->get(['imei_1', 'imei_2', 'serial_number']) as $unit) {
            foreach (UnitIdentifiers::keys($unit) as $key) {
                $keys[implode('|', $key)] = $key;
            }
        }

        return array_values($keys);
    }

    /** @return array<string, int> rows removed per table */
    public function purge(string $storeId): array
    {
        if (! Schema::hasTable('inventory_units')) {
            return [];
        }
        $unitIds = DB::table('inventory_units')->where('store_id', $storeId)->pluck('id');

        return array_filter([
            'inventory_unit_conflicts' => DB::table('inventory_unit_conflicts')->whereIn('holder_unit_id', $unitIds)->orWhereIn('conflicting_unit_id', $unitIds)->delete(),
            'inventory_unit_identifiers' => DB::table('inventory_unit_identifiers')->whereIn('holder_unit_id', $unitIds)->delete(),
            'online_order_unit_allocations' => Schema::hasTable('online_order_unit_allocations')
                ? DB::table('online_order_unit_allocations')->whereIn('online_order_id', DB::table('online_orders')->where('store_id', $storeId)->select('id'))->delete()
                : 0,
        ]);
    }

    /** @param list<array{0: string, 1: string}> $keys */
    public function resettle(string $ownerId, array $keys): void
    {
        foreach ($keys as [$kind, $value]) {
            $this->identity->settleKey($ownerId, $kind, $value);
        }
    }
}
