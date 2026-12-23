<?php

namespace App\Services\Units;

use App\Models\InventoryUnit;
use App\Models\InventoryUnitConflict;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;

class UnitIdentityService
{
    public const RESOLVED_PAIRS = ['distinct_devices', 'imei_override'];

    public function __construct(private readonly UnitStock $stock, private readonly SoldTwiceIncidents $soldTwice) {}

    /** @param list<string> $unitIds */
    public function settleUnits(array $unitIds): void
    {
        if ($unitIds === []) {
            return;
        }
        $units = InventoryUnit::withTrashed()->whereIn('id', $unitIds)->with('store:id,user_id')->get();
        $keys = [];
        $unitsByKey = [];
        foreach ($units as $unit) {
            $owner = $unit->store?->user_id;
            if (! $owner) {
                continue;
            }
            foreach (UnitIdentifiers::keys($unit) as [$kind, $value]) {
                $keys["{$owner}|{$kind}|{$value}"] = [$owner, $kind, $value];
                $unitsByKey["{$owner}|{$kind}|{$value}"][] = $unit->id;
            }
        }
        $previous = DB::table('inventory_unit_identifiers')->whereIn('holder_unit_id', $unitIds)->get(['owner_user_id', 'kind', 'value']);
        foreach ($previous as $row) {
            $keys["{$row->owner_user_id}|{$row->kind}|{$row->value}"] = [$row->owner_user_id, $row->kind, $row->value];
        }
        $open = InventoryUnitConflict::whereNull('resolved_at')->where('type', InventoryUnitConflict::TYPE_IDENTITY)->whereIn('conflicting_unit_id', $unitIds)->get();
        foreach ($open as $c) {
            $keys["{$c->owner_user_id}|{$c->kind}|{$c->value}"] = [$c->owner_user_id, $c->kind, $c->value];
        }

        ksort($keys);
        $failed = [];
        foreach ($keys as $key => [$owner, $kind, $value]) {
            if (! $this->isolated(fn () => $this->settleKey($owner, $kind, $value), "{$kind}:{$value}")) {
                array_push($failed, ...($unitsByKey[$key] ?? []));
            }
        }
        foreach ($units as $unit) {
            $ok = $this->isolated(fn () => $this->soldTwice->check($unit), "sold_twice:{$unit->id}");
            $ok = $this->isolated(fn () => app(\App\Services\OnlineOrders\ReservationConflicts::class)->check($unit), "reservation:{$unit->id}") && $ok;
            if (! $ok) {
                $failed[] = $unit->id;
            }
        }
        $this->markForRetry(array_values(array_unique($failed)));
    }

    public function settleKey(string $owner, string $kind, string $value): void
    {
        DB::table('inventory_unit_identifiers')->insertOrIgnore([
            'id' => (string) Str::uuid(), 'owner_user_id' => $owner, 'kind' => $kind, 'value' => $value,
            'created_at' => now(), 'updated_at' => now(),
        ]);
        $claim = DB::table('inventory_unit_identifiers')->where(['owner_user_id' => $owner, 'kind' => $kind, 'value' => $value])->lockForUpdate()->first();

        $candidates = $this->candidates($owner, $kind, $value);
        $live = $candidates->filter(fn (InventoryUnit $u) => $this->stock->isLive($u));
        $openConflicts = InventoryUnitConflict::where(['owner_user_id' => $owner, 'type' => InventoryUnitConflict::TYPE_IDENTITY, 'kind' => $kind, 'value' => $value])->whereNull('resolved_at')->get();
        $pairs = $this->resolvedPairs($owner, $kind, $value);

        foreach ($openConflicts as $conflict) {
            $holder = $candidates->firstWhere('id', $conflict->holder_unit_id);
            $challenger = $candidates->firstWhere('id', $conflict->conflicting_unit_id);
            if (! $challenger || ($holder && ! $live->contains('id', $holder->id) && $this->stock->leftBefore($holder, $challenger->created_at))) {
                $conflict->forceFill(['resolved_at' => now(), 'resolution' => $challenger ? 'superseded' : 'removed_registration', 'open_key' => null])->save();
            }
        }

        $holder = $this->chooseHolder($claim?->holder_unit_id, $candidates, $live);
        DB::table('inventory_unit_identifiers')->where('id', $claim->id)->update(['holder_unit_id' => $holder?->id, 'updated_at' => now()]);

        foreach ($live as $unit) {
            if (! $holder || $unit->id === $holder->id || isset($pairs[$this->pairKey($holder->id, $unit->id)])) {
                continue;
            }
            $openKey = "{$unit->id}|{$kind}|{$value}";
            InventoryUnitConflict::firstOrCreate(['open_key' => $openKey], [
                'owner_user_id' => $owner, 'type' => InventoryUnitConflict::TYPE_IDENTITY, 'kind' => $kind, 'value' => $value,
                'holder_unit_id' => $holder->id, 'conflicting_unit_id' => $unit->id, 'detected_at' => now(),
            ]);
        }

        foreach ($candidates as $unit) {
            $this->project($unit);
        }
    }

    public function project(InventoryUnit $unit): void
    {
        $conflictId = InventoryUnitConflict::whereNull('resolved_at')->where('type', InventoryUnitConflict::TYPE_IDENTITY)
            ->where('conflicting_unit_id', $unit->id)->orderBy('detected_at')->value('id');
        $status = $conflictId ? 'conflict' : 'verified';
        if ($unit->identity_status === $status && $unit->identity_conflict_id === $conflictId) {
            return;
        }
        $unit->forceFill([
            'identity_status' => $status,
            'identity_conflict_id' => $conflictId,
            '_version' => (int) $unit->_version + 1,
        ])->saveQuietly();
    }

    /** @return Collection<int, InventoryUnit> */
    private function candidates(string $owner, string $kind, string $value): Collection
    {
        $storeIds = DB::table('stores')->where('user_id', $owner)->pluck('id');

        return InventoryUnit::whereIn('store_id', $storeIds)
            ->where(fn ($q) => $kind === 'imei'
                ? $q->where('imei_1', $value)->orWhere('imei_2', $value)
                : $q->where('serial_number', $value))
            ->orderBy('created_at')->orderBy('id')
            ->get();
    }

    /** @param Collection<int, InventoryUnit> $candidates @param Collection<int, InventoryUnit> $live */
    private function chooseHolder(?string $current, Collection $candidates, Collection $live): ?InventoryUnit
    {
        if ($current && ($held = $live->firstWhere('id', $current))) {
            return $held;
        }
        if ($current && ($heir = $candidates->first(fn (InventoryUnit $u) => $u->source_unit_id === $current))) {
            return $heir;
        }

        return $live->first() ?? $candidates->last();
    }

    private function resolvedPairs(string $owner, string $kind, string $value): array
    {
        return InventoryUnitConflict::where(['owner_user_id' => $owner, 'kind' => $kind, 'value' => $value])
            ->whereIn('resolution', self::RESOLVED_PAIRS)->get(['holder_unit_id', 'conflicting_unit_id'])
            ->mapWithKeys(fn ($c) => [$this->pairKey($c->holder_unit_id, $c->conflicting_unit_id) => true])->all();
    }

    private function pairKey(?string $a, ?string $b): string
    {
        $pair = [(string) $a, (string) $b];
        sort($pair);

        return implode('|', $pair);
    }

    private function isolated(callable $work, string $label): bool
    {
        try {
            DB::transaction($work);

            return true;
        } catch (\Throwable $e) {
            Log::warning("Unit settlement skipped {$label}: ".$e->getMessage());
            report($e);

            return false;
        }
    }

    /** @param list<string> $unitIds */
    private function markForRetry(array $unitIds): void
    {
        if ($unitIds === []) {
            return;
        }
        InventoryUnit::withTrashed()->whereIn('id', $unitIds)->update(['identity_status' => null, '_version' => DB::raw('_version + 1'), 'updated_at' => now()]);
    }
}
