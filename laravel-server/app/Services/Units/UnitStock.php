<?php

namespace App\Services\Units;

use App\Models\InventoryUnit;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/** A device's stock state, derived from its movements (device-tracking design 4.4); never stored. */
class UnitStock
{
    private ?bool $movementsSoftDelete = null;

    public function onHand(InventoryUnit $unit): int
    {
        $base = $unit->trashed() ? 0 : 1;

        return $base + (int) $this->movements($unit->id)->sharedLock()->sum('quantity');
    }

    public function isSuperseded(InventoryUnit $unit): bool
    {
        return InventoryUnit::where('source_unit_id', $unit->id)->exists();
    }

    public function isLive(InventoryUnit $unit): bool
    {
        return $this->onHand($unit) >= 1 && ! $this->isSuperseded($unit);
    }

    /** True when the device left stock (an exit movement or a transfer handover) before $moment. */
    public function leftBefore(InventoryUnit $unit, mixed $moment): bool
    {
        $exit = $this->movements($unit->id)->where('quantity', '<', 0)->orderByDesc('movement_date')
            ->value(DB::raw('COALESCE(movement_date, created_at)'));
        $heirCreated = InventoryUnit::where('source_unit_id', $unit->id)->min('created_at');
        $left = collect([$exit, $heirCreated])->filter()->min();

        return $left !== null && strtotime((string) $left) <= strtotime((string) $moment);
    }

    /** @return list<string> sale ids that took this device out */
    public function saleIds(string $unitId): array
    {
        return $this->movements($unitId)->where('movement_type', 'sale')->pluck('reference_id')->filter()->unique()->values()->all();
    }

    private function movements(string $unitId)
    {
        $this->movementsSoftDelete ??= Schema::hasColumn('stock_movements', 'deleted_at');

        return DB::table('stock_movements')->where('inventory_unit_id', $unitId)
            ->when($this->movementsSoftDelete, fn ($q) => $q->whereNull('deleted_at'));
    }
}
