<?php

namespace App\Services\Admin;

use App\Models\Store;
use App\Models\SyncFailure;
use App\Models\SyncHealthDaily;
use App\Services\Admin\Concerns\ResolvesDeviceLabels;
use App\Services\Sync\SyncFailureRecorder;
use Illuminate\Pagination\LengthAwarePaginator;

class AdminSyncHealthService
{
    use ResolvesDeviceLabels;

    private const PER_PAGE = 50;

    private const WORST_STORES = 10;

    private const REASON_GROUPS = 20;

    private const NOT_REFUSALS = ['cross_store_reference', 'sync_throttled'];

    private const REASON_TABLES = 3;

    public function __construct(private UnresolvedReferenceService $unresolvedReferences) {}

    public function platformSummary(int $days = 7): array
    {
        $since = $this->windowStart($days);

        return [
            'success_rate_today' => $this->successRate($this->windowStart(1)),
            'success_rate_7d' => $this->successRate($since),
            'failures_by_reason' => $this->failuresByReason($since),
            'worst_stores' => $this->worstStores($since),
            // A-296: purchase_order_items with no purchase_orders row at all, in any state — can't be
            // attributed to one store (its only parent is what would have named one), so it's platform-wide.
            'orphaned_purchase_order_items' => $this->unresolvedReferences->orphanedPurchaseOrderItemsCount(),
        ];
    }

    /**
     * $days counts whole days inclusive of today, so 1 is today and 7 is a
     * true week. Every figure on the card shares this one boundary: a rolling
     * cutoff for the failure lists and a day-start cutoff for the daily tally
     * would disagree, showing a degraded rate above "No refusals recorded".
     */
    private function windowStart(int $days): \Illuminate\Support\Carbon
    {
        return now()->subDays(max(0, $days - 1))->startOfDay();
    }

    public function storeHealth(string $storeId, int $page = 1, ?string $reason = null): array
    {
        $store = Store::withTrashed()->find($storeId);

        $daily = SyncHealthDaily::where('store_id', $storeId)
            ->orderByDesc('date')
            ->limit(30)
            ->get()
            ->map(fn (SyncHealthDaily $row) => [
                'date' => $row->date->toDateString(),
                'accepted' => $row->changes_accepted,
                'refused' => $row->changes_refused,
                'conflicted' => $row->changes_conflicted,
                'queued_peak' => $row->changes_queued_peak,
            ])
            ->values()
            ->all();

        $paginator = SyncFailure::where('store_id', $storeId)
            ->when(in_array($reason, SyncFailureRecorder::KNOWN_REASONS, true), fn ($query) => $query->where('reason', $reason))
            ->orderByDesc('created_at')
            ->paginate(self::PER_PAGE, ['*'], 'page', max(1, $page));
        $failures = collect($paginator->items());
        $reasons = $this->reasons($storeId);
        $labels = $this->deviceLabels($storeId, [...$failures->pluck('device_id')->all(), ...array_column($reasons, 'device_id')]);

        return [
            'store_name' => $store?->name,
            'last_sync_at' => $store?->last_sync_at?->toIso8601String(),
            'daily' => $daily,
            'reasons' => array_map(fn (array $group) => $group + ['device_label' => $labels[$group['device_id']] ?? null], $reasons),
            'failures' => [
                'data' => $failures->map(fn (SyncFailure $failure) => [
                    'id' => $failure->id,
                    'table_name' => $failure->table_name,
                    'record_id' => $failure->record_id,
                    'operation' => $failure->operation,
                    'reason' => $failure->reason,
                    'device_id' => $failure->device_id,
                    'device_label' => $labels[$failure->device_id] ?? null,
                    'app_version' => $failure->app_version,
                    'created_at' => $failure->created_at?->toIso8601String(),
                ])->all(),
                'meta' => $this->meta($paginator),
            ],
        ];
    }

    /** @return list<array{reason: string, count: int, tables: list<string>, last_at: ?string, device_id: ?string}> */
    private function reasons(string $storeId): array
    {
        $window = SyncFailure::where('store_id', $storeId)
            ->where('created_at', '>=', $this->windowStart(7))
            ->whereNotIn('reason', self::NOT_REFUSALS);

        $byTable = (clone $window)
            ->selectRaw('reason, table_name, COUNT(*) as total, MAX(created_at) as last_at')
            ->groupBy('reason', 'table_name')
            ->toBase()
            ->get()
            ->sortByDesc(fn ($row) => [(int) $row->total, (string) $row->last_at])
            ->groupBy('reason');

        $devices = ! SyncFailure::hasDeviceColumns() ? collect() : (clone $window)
            ->whereNotNull('device_id')
            ->selectRaw('reason, device_id, COUNT(*) as total, MAX(created_at) as last_at')
            ->groupBy('reason', 'device_id')
            ->toBase()
            ->get()
            ->sortByDesc(fn ($row) => [(int) $row->total, (string) $row->last_at])
            ->groupBy('reason');

        return $byTable->map(fn ($rows, $reason) => [
            'reason' => (string) $reason,
            'count' => (int) $rows->sum('total'),
            'tables' => $rows->take(self::REASON_TABLES)->pluck('table_name')->values()->all(),
            'last_at' => \Illuminate\Support\Carbon::parse($rows->max('last_at'))->toIso8601String(),
            'device_id' => $devices->get($reason)?->first()?->device_id,
        ])
            ->sortByDesc('count')
            ->take(self::REASON_GROUPS)
            ->values()
            ->all();
    }

    private function successRate(\Illuminate\Support\Carbon $since): ?string
    {
        $totals = SyncHealthDaily::where('date', '>=', $since)
            ->selectRaw('COALESCE(SUM(changes_accepted), 0) as accepted, COALESCE(SUM(changes_refused), 0) as refused')
            ->first();

        $accepted = (int) ($totals->accepted ?? 0);
        $refused = (int) ($totals->refused ?? 0);
        $total = $accepted + $refused;

        if ($total === 0) {
            return null;
        }

        return round(($accepted / $total) * 100, 1).'%';
    }

    private function failuresByReason(\Illuminate\Support\Carbon $since): array
    {
        return SyncFailure::where('created_at', '>=', $since)
            ->selectRaw('reason, COUNT(*) as total')
            ->groupBy('reason')
            ->orderByDesc('total')
            ->limit(self::REASON_GROUPS)
            ->toBase()
            ->get()
            ->mapWithKeys(fn ($row) => [$row->reason => (int) $row->total])
            ->all();
    }

    private function worstStores(\Illuminate\Support\Carbon $since): array
    {
        $counts = SyncFailure::where('created_at', '>=', $since)
            ->whereNotNull('store_id')
            ->selectRaw('store_id, COUNT(*) as refused')
            ->groupBy('store_id')
            ->orderByDesc('refused')
            ->limit(self::WORST_STORES)
            ->toBase()
            ->get();

        $names = Store::withTrashed()
            ->whereIn('id', $counts->pluck('store_id'))
            ->pluck('name', 'id');

        return $counts->map(fn ($row) => [
            'store_id' => $row->store_id,
            'store_name' => $names[$row->store_id] ?? null,
            'refused' => (int) $row->refused,
        ])->all();
    }

    private function meta(LengthAwarePaginator $paginator): array
    {
        return [
            'current_page' => $paginator->currentPage(),
            'last_page' => $paginator->lastPage(),
            'total' => $paginator->total(),
            'per_page' => $paginator->perPage(),
        ];
    }
}
