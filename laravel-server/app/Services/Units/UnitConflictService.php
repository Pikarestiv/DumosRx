<?php

namespace App\Services\Units;

use App\Exceptions\OnlineOrderRefusal;
use App\Models\ActivityLog;
use App\Models\InventoryUnit;
use App\Models\InventoryUnitConflict;
use App\Models\Notification;
use App\Models\Store;
use App\Models\User;
use App\Services\OnlineOrders\OnlineOrderActor;
use Illuminate\Support\Facades\DB;

/**
 * The two server decisions on identity conflicts (device-tracking design 7.5 and 7.6), the
 * business-wide conflict list and the branch lookup. Both decisions need a connection; the
 * normal resolutions (fix the number, remove, merge) are synced writes settled on push.
 */
class UnitConflictService
{
    public const OVERRIDE_REASON_MIN = 20;

    public function __construct(private readonly UnitIdentityService $identity, private readonly UnitStock $stock) {}

    /** @return list<array<string, mixed>> */
    public function openConflicts(string $ownerId): array
    {
        $conflicts = InventoryUnitConflict::where('owner_user_id', $ownerId)->whereNull('resolved_at')->orderBy('detected_at')->limit(50)->get();
        $units = InventoryUnit::withTrashed()->whereIn('id', $conflicts->flatMap(fn ($c) => [$c->holder_unit_id, $c->conflicting_unit_id])->filter())
            ->with(['store:id,name', 'product:id,name'])->get()->keyBy('id');

        return $conflicts->map(fn (InventoryUnitConflict $c) => [
            'id' => $c->id,
            'type' => $c->type,
            'kind' => $c->kind,
            'value' => $c->value,
            'detected_at' => $c->detected_at->toIso8601String(),
            'sale_ids' => $c->sale_ids ?? [],
            'holder' => $this->describe($units->get($c->holder_unit_id)),
            'conflicting' => $this->describe($units->get($c->conflicting_unit_id)),
        ])->values()->all();
    }

    public function resolveDistinct(string $conflictId, OnlineOrderActor $actor, string $note): InventoryUnitConflict
    {
        $actor->authorize('adjust_stock_counts');

        return $this->decide($conflictId, $actor, function (InventoryUnitConflict $c) use ($note) {
            if ($c->kind !== 'serial') {
                throw new OnlineOrderRefusal('imei_needs_override', 'An IMEI identifies one device worldwide. Fix the number, remove the registration, or ask the owner to record an IMEI exception.', 422);
            }

            return ['resolution' => 'distinct_devices', 'note' => $note, 'action' => 'INVENTORY_UNIT_SERIAL_DISTINCT'];
        });
    }

    public function overrideImei(string $conflictId, OnlineOrderActor $actor, string $reason): InventoryUnitConflict
    {
        if (! $actor->isOwner() || $actor->user->id !== $actor->store->user_id) {
            throw new OnlineOrderRefusal('owner_only', 'Only the store owner can record an IMEI exception.', 403);
        }
        if (mb_strlen(trim($reason)) < self::OVERRIDE_REASON_MIN) {
            throw new OnlineOrderRefusal('reason_required', 'Give a reason of at least 20 characters.', 422);
        }

        $conflict = $this->decide($conflictId, $actor, function (InventoryUnitConflict $c) use ($reason) {
            if ($c->kind !== 'imei') {
                throw new OnlineOrderRefusal('not_imei', 'This exception is only for IMEI conflicts.', 422);
            }
            $snapshot = collect([$c->holder_unit_id, $c->conflicting_unit_id])->map(function ($id) {
                $unit = InventoryUnit::withTrashed()->find($id);

                return $unit ? [
                    'id' => $unit->id, 'store_id' => $unit->store_id, 'product_id' => $unit->product_id,
                    'imei_1' => $unit->imei_1, 'imei_2' => $unit->imei_2, 'serial_number' => $unit->serial_number,
                    'movements' => DB::table('stock_movements')->where('inventory_unit_id', $unit->id)->count(),
                ] : null;
            })->all();

            return ['resolution' => 'imei_override', 'note' => $reason, 'override_snapshot' => $snapshot, 'action' => 'INVENTORY_UNIT_IMEI_OVERRIDE'];
        });

        $managers = User::whereIn('store_id', Store::where('user_id', $actor->store->user_id)->pluck('id'))->get()
            ->filter(fn (User $u) => OnlineOrderActor::holds($u, 'adjust_stock_counts'))->pluck('id');
        Notification::bulkCreateFor($managers, [
            'title' => 'IMEI exception recorded',
            'message' => "The owner recorded IMEI {$conflict->value} as shared by two devices. Reason: {$reason}",
            'type' => 'inventory',
            'store_id' => $actor->store->id,
        ]);

        return $conflict;
    }

    /** A reserved device sold at the till, closed by hand once a manager has dealt with the order (audited). */
    public function acknowledgeReservation(string $conflictId, OnlineOrderActor $actor, string $note): InventoryUnitConflict
    {
        if (! $actor->can('manage_online_store') && ! $actor->can('adjust_stock_counts')) {
            throw new OnlineOrderRefusal('forbidden', 'You need manage_online_store or adjust_stock_counts to do this.', 403);
        }

        return DB::transaction(function () use ($conflictId, $actor, $note) {
            $conflict = InventoryUnitConflict::where('owner_user_id', $actor->store->user_id)->where('type', \App\Services\OnlineOrders\ReservationConflicts::TYPE)
                ->lockForUpdate()->findOrFail($conflictId);
            if ($conflict->resolved_at !== null) {
                throw new OnlineOrderRefusal('already_resolved', 'This was already resolved.', 409);
            }
            $conflict->forceFill([
                'resolution' => 'acknowledged', 'note' => $note, 'resolved_at' => now(), 'open_key' => null,
                'resolved_by_user_id' => $actor->user->id, 'resolved_device_id' => $actor->deviceId, 'resolved_device_label' => $actor->deviceLabel,
            ])->save();
            ActivityLog::create([
                'user_id' => $actor->user->id, 'store_id' => $actor->store->id, 'action' => 'ONLINE_ORDER_RESERVATION_CONFLICT_RESOLVED',
                'description' => 'Reserved device sold at the till', 'table_name' => 'online_orders', 'record_id' => $conflict->value,
                'properties' => ['conflict_id' => $conflict->id, 'inventory_unit_id' => $conflict->holder_unit_id, 'note' => $note, 'device_label' => $actor->deviceLabel],
            ]);

            return $conflict;
        });
    }

    /** Live registrations of an identifier at the business's other branches (device-tracking design 6.2 step 3). */
    public function lookup(string $ownerId, string $raw, ?string $exceptStoreId): array
    {
        $imei = UnitIdentifiers::imei($raw);
        $serial = UnitIdentifiers::serial($raw);
        $storeIds = Store::where('user_id', $ownerId)->pluck('id');

        return InventoryUnit::whereIn('store_id', $storeIds)
            ->when($exceptStoreId, fn ($q) => $q->where('store_id', '!=', $exceptStoreId))
            ->where(fn ($q) => $q->when($imei, fn ($q) => $q->where('imei_1', $imei)->orWhere('imei_2', $imei))->orWhere('serial_number', $serial ?? ''))
            ->with(['store:id,name', 'product:id,name'])->limit(10)->get()
            ->filter(fn (InventoryUnit $u) => $this->stock->isLive($u))
            ->map(fn (InventoryUnit $u) => $this->describe($u))->values()->all();
    }

    private function decide(string $conflictId, OnlineOrderActor $actor, callable $decision): InventoryUnitConflict
    {
        return DB::transaction(function () use ($conflictId, $actor, $decision) {
            $conflict = InventoryUnitConflict::where('owner_user_id', $actor->store->user_id)->where('type', InventoryUnitConflict::TYPE_IDENTITY)
                ->lockForUpdate()->findOrFail($conflictId);
            if ($conflict->resolved_at !== null) {
                throw new OnlineOrderRefusal('already_resolved', 'This conflict was already resolved.', 409);
            }
            $outcome = $decision($conflict);
            $conflict->forceFill([
                'resolution' => $outcome['resolution'],
                'note' => $outcome['note'],
                'override_snapshot' => $outcome['override_snapshot'] ?? null,
                'resolved_at' => now(),
                'resolved_by_user_id' => $actor->user->id,
                'resolved_device_id' => $actor->deviceId,
                'resolved_device_label' => $actor->deviceLabel,
                'open_key' => null,
            ])->save();
            ActivityLog::create([
                'user_id' => $actor->user->id, 'store_id' => $actor->store->id, 'action' => $outcome['action'],
                'description' => "Device {$conflict->kind} {$conflict->value}", 'table_name' => 'inventory_units',
                'record_id' => $conflict->conflicting_unit_id,
                'properties' => ['conflict_id' => $conflict->id, 'note' => $outcome['note'], 'device_id' => $actor->deviceId, 'device_label' => $actor->deviceLabel],
            ]);
            $this->identity->settleKey($conflict->owner_user_id, $conflict->kind, $conflict->value);

            return $conflict;
        });
    }

    private function describe(?InventoryUnit $unit): ?array
    {
        return $unit ? [
            'id' => $unit->id, 'store_id' => $unit->store_id, 'store_name' => $unit->store?->name,
            'product_id' => $unit->product_id, 'product_name' => $unit->product?->name,
            'imei_1' => $unit->imei_1, 'imei_2' => $unit->imei_2, 'serial_number' => $unit->serial_number,
            'registered_at' => $unit->created_at?->toIso8601String(), 'live' => $this->stock->isLive($unit),
        ] : null;
    }
}
