<?php

namespace App\Services\Admin\StoreStatus;

use App\Models\Store;
use App\Models\StoreStatusSnapshot;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

final class StoreStatusListFields
{
    public const SORT = 'needs_you';

    private const UNKNOWN_RANK = 5;

    public static function available(): bool
    {
        return once(fn () => Schema::hasTable('store_status_snapshots'));
    }

    public static function hasListColumns(): bool
    {
        return once(fn () => Schema::hasColumn('store_status_snapshots', 'stock_at_cost'));
    }

    /** @param Builder<Store> $query */
    public static function withSnapshots(Builder $query): void
    {
        $query->when(self::available(), fn ($q) => $q->with('statusSnapshot'));
    }

    /** @param Builder<Store> $query */
    public static function orderByNeedsYou(Builder $query): void
    {
        if (! self::available()) {
            $query->orderBy('stores.id');

            return;
        }

        $query->orderByRaw('COALESCE((SELECT needs_rank FROM store_status_snapshots WHERE store_status_snapshots.store_id = stores.id), '.self::UNKNOWN_RANK.') ASC')
            ->orderByRaw('COALESCE((SELECT sales_30d_count FROM store_status_snapshots WHERE store_status_snapshots.store_id = stores.id), 0) DESC')
            ->orderBy('stores.id');
    }

    /** @return array{key: string, label: string, display_label: string, needs_rank: int, contact_at: ?string, last_sale_at: ?string, stuck_changes: int, computed_at: string}|null */
    public static function row(Store $store): ?array
    {
        $snapshot = $store->relationLoaded('statusSnapshot') ? $store->statusSnapshot : null;

        if (! $snapshot instanceof StoreStatusSnapshot) {
            return null;
        }

        $label = StoreOperatingStatus::LABELS[$snapshot->operating_status] ?? $snapshot->operating_status;

        return [
            'key' => $snapshot->operating_status,
            'label' => $label,
            'display_label' => $store->isSuspended() ? Store::STATUS_SUSPENDED : $label,
            'needs_rank' => $snapshot->needs_rank,
            'contact_at' => $snapshot->contact_at?->toIso8601String(),
            'last_sale_at' => $snapshot->last_sale_at?->toIso8601String(),
            'stuck_changes' => $snapshot->stuck_changes,
            'computed_at' => $snapshot->computed_at->toIso8601String(),
        ];
    }

    /**
     * @param  Builder<Store>  $filtered
     * @return array<string, int>
     */
    public static function counts(Builder $filtered): array
    {
        $listed = (clone $filtered)->withTrashed()->whereNull('stores.deleted_at')->where('stores.is_demo', false);
        $suspended = 'LOWER(COALESCE(stores.status, ?)) = ?';
        $suspendedCount = (clone $listed)->whereRaw($suspended, ['', 'suspended'])->count();
        $ids = $listed->whereRaw("NOT ({$suspended})", ['', 'suspended'])->select('stores.id');
        $counts = array_fill_keys(array_keys(StoreOperatingStatus::LABELS), 0);

        if (! self::available()) {
            return $counts + ['unknown' => $ids->count(), 'need_you' => 0, 'suspended' => $suspendedCount];
        }

        $rows = DB::table('store_status_snapshots')
            ->whereIn('store_id', $ids)
            ->groupBy('operating_status')
            ->selectRaw('operating_status, COUNT(*) as stores, SUM(CASE WHEN needs_rank <= 3 THEN 1 ELSE 0 END) as need_you')
            ->get();

        foreach ($rows as $row) {
            if (array_key_exists($row->operating_status, $counts)) {
                $counts[$row->operating_status] = (int) $row->stores;
            }
        }

        return $counts + [
            'unknown' => (clone $ids)->count() - (int) $rows->sum('stores'),
            'need_you' => (int) $rows->sum('need_you'),
            'suspended' => $suspendedCount,
        ];
    }
}
