<?php

namespace App\Services\Web;

use App\Models\Sale;
use App\Models\Store;
use App\Models\User;
use App\Services\Sync\SyncOwnershipResolver;
use Illuminate\Support\Collection;

class BranchesTodayService
{
    public const MAX_BRANCHES = 50;

    public function __construct(private SyncOwnershipResolver $ownership) {}

    /**
     * @return array{branches: array<int, array<string, mixed>>, total_branches: int}
     */
    public function forUser(User $user): array
    {
        $storeIds = $this->ownership->resolveOwnershipIdentity($user)['storeIds'];
        $stores = Store::whereIn('id', $storeIds)
            ->orderBy('name')
            ->limit(self::MAX_BRANCHES)
            ->get(['id', 'name', 'currency', 'timezone', 'last_sync_at']);
        $totals = $this->todayTotals($stores);

        return [
            'branches' => $stores->map(fn (Store $store) => [
                'store_id' => $store->id,
                'name' => $store->name,
                'currency' => $store->currency ?: 'NGN',
                'sales_count' => (int) ($totals[$store->id]->sales_count ?? 0),
                'gross_sales' => round((float) ($totals[$store->id]->gross_sales ?? 0), 2),
                'last_sync_at' => $store->last_sync_at?->toIso8601ZuluString(),
            ])->values()->all(),
            'total_branches' => Store::whereIn('id', $storeIds)->count(),
        ];
    }

    /**
     * @param  Collection<int, Store>  $stores
     */
    private function todayTotals(Collection $stores): Collection
    {
        if ($stores->isEmpty()) {
            return collect();
        }

        return Sale::query()
            ->where(function ($q) use ($stores) {
                foreach ($stores as $store) {
                    $q->orWhere(fn ($day) => $day->where('store_id', $store->id)
                        ->whereBetween('transaction_date', $store->localDayRangeUtc()));
                }
            })
            ->groupBy('store_id')
            ->selectRaw('store_id, COUNT(*) as sales_count, COALESCE(SUM(total_amount), 0) as gross_sales')
            ->get()
            ->keyBy('store_id');
    }
}
