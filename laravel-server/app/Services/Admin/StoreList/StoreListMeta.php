<?php

namespace App\Services\Admin\StoreList;

use App\Models\Store;
use App\Services\Admin\Filters\StoreListFilters;
use App\Services\Admin\StoreStatus\StoreStatusListFields;
use App\Support\CurrencyTotals;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;

final class StoreListMeta
{
    /**
     * @param  Builder<Store>  $filtered
     * @return array<string, mixed>
     */
    public static function for(StoreListFilters $filters, Builder $filtered): array
    {
        $meta = [
            'status_counts' => StoreStatusListFields::counts(StoreListQuery::filtered($filters, withOperatingStatus: false)),
            'tab_counts' => self::tabCounts($filters),
            'owner_count' => (clone $filtered)->distinct()->count('stores.user_id'),
        ];

        if ($filters->includeRevenue) {
            $meta['totals'] = self::totals($filtered);
        }

        return $meta;
    }

    /** @return array<string, int> */
    private static function tabCounts(StoreListFilters $filters): array
    {
        $base = StoreListQuery::filtered($filters, withTab: false);
        $counts = [];

        foreach (StoreListFilters::TABS as $tab) {
            $counts[$tab] = StoreListQuery::tab(clone $base, $tab)->count();
        }

        return $counts;
    }

    /**
     * @param  Builder<Store>  $filtered
     * @return array{store_count: int, sales_30d_by_currency: array<string, float>, stock_at_cost_by_currency: array<string, float>}
     */
    private static function totals(Builder $filtered): array
    {
        $ids = (clone $filtered)->withTrashed()->whereNull('stores.deleted_at')->where('stores.is_demo', false)->select('stores.id');
        $rows = StoreStatusListFields::available() && StoreStatusListFields::hasListColumns()
            ? DB::table('store_status_snapshots')
                ->join('stores', 'stores.id', '=', 'store_status_snapshots.store_id')
                ->whereIn('store_status_snapshots.store_id', $ids)
                ->whereNotNull('store_status_snapshots.sales_30d_amount')
                ->groupBy('stores.currency')
                ->selectRaw('stores.currency as currency, SUM(store_status_snapshots.sales_30d_amount) as sales, SUM(store_status_snapshots.stock_at_cost) as stock')
                ->get()
            : collect();

        return [
            'store_count' => (clone $ids)->count(),
            'sales_30d_by_currency' => CurrencyTotals::fromPairs($rows->map(fn ($row) => ['currency' => $row->currency, 'amount' => $row->sales])),
            'stock_at_cost_by_currency' => CurrencyTotals::fromPairs($rows->map(fn ($row) => ['currency' => $row->currency, 'amount' => $row->stock])),
        ];
    }
}
