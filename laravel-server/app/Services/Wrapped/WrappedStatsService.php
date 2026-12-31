<?php

namespace App\Services\Wrapped;

use App\Models\Store;
use App\Models\User;
use App\Services\Admin\AdminStoreMetricsService;
use App\Support\CurrencyTotals;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

class WrappedStatsService
{
    public const YEAR = 2026;

    public const TIMEZONE = 'Africa/Lagos';

    public const MIN_PRIOR_YEAR_SALES = 50;

    private const NOT_COMPLETED_STATUSES = ['failed', 'refunded', 'pending'];

    private const RECEIVED_AMOUNT = 'CASE WHEN sales.amount_paid < sales.total_amount THEN sales.amount_paid ELSE sales.total_amount END';

    public function __construct(private AdminStoreMetricsService $metrics) {}

    /**
     * @param  Collection<int, Store>  $stores
     * @return array{stores: array<int, array<string, mixed>>, sales: int, revenue: array<string, float>}
     */
    public function forOwner(User $owner, Collection $stores, int $year): array
    {
        $creditOwnerLegacySales = $owner->stores()->where('is_demo', false)->count() <= 1;
        $sections = $stores
            ->map(fn (Store $store) => $this->forStore($store, $year, $creditOwnerLegacySales))
            ->filter()
            ->values()
            ->all();

        return [
            'stores' => $sections,
            'sales' => array_sum(array_column($sections, 'sales')),
            'revenue' => CurrencyTotals::fromPairs(array_map(
                fn (array $s) => ['currency' => $s['currency'], 'amount' => $s['revenue']],
                $sections,
            )),
        ];
    }

    /**
     * @return array<string, mixed>|null
     */
    public function forStore(Store $store, int $year, bool $creditOwnerLegacySales = true): ?array
    {
        $totals = $this->totals($store, $year, $creditOwnerLegacySales);
        if ($totals['sales'] === 0) {
            return null;
        }

        $prior = $this->totals($store, $year - 1, $creditOwnerLegacySales);

        return [
            'store_id' => $store->id,
            'store_name' => $store->name,
            'currency' => $store->currency,
            'sales' => $totals['sales'],
            'revenue' => $totals['revenue'],
            'top_products' => $this->topProducts($store, $year, $creditOwnerLegacySales),
            'best_day' => $this->bestDay($store, $year, $creditOwnerLegacySales),
            'busiest_month' => $this->busiestMonth($store, $year, $creditOwnerLegacySales),
            'growth_pct' => $prior['sales'] >= self::MIN_PRIOR_YEAR_SALES && $prior['revenue'] > 0
                ? round((($totals['revenue'] - $prior['revenue']) / $prior['revenue']) * 100, 1)
                : null,
        ];
    }

    /**
     * @return array{0: Carbon, 1: Carbon}
     */
    public function yearRangeUtc(int $year): array
    {
        $start = Carbon::create($year, 1, 1, 0, 0, 0, self::TIMEZONE);

        return [$start->copy()->utc(), $start->copy()->addYear()->utc()];
    }

    private function completedSales(Store $store, int $year, bool $creditOwnerLegacySales): Builder
    {
        [$from, $to] = $this->yearRangeUtc($year);

        return $this->metrics->salesQuery($store, $creditOwnerLegacySales)
            ->where('sales.created_at', '>=', $from)
            ->where('sales.created_at', '<', $to)
            ->where(fn (Builder $q) => $q->whereNull('sales.payment_status')
                ->orWhereNotIn('sales.payment_status', self::NOT_COMPLETED_STATUSES));
    }

    /**
     * @return array{sales: int, revenue: float}
     */
    private function totals(Store $store, int $year, bool $credit): array
    {
        $sales = $this->completedSales($store, $year, $credit);
        $row = (clone $sales)
            ->selectRaw('COUNT(*) as sales_count, COALESCE(SUM('.self::RECEIVED_AMOUNT.'), 0) as gross')
            ->first();

        $refunds = (float) DB::table('returns')
            ->whereNull('deleted_at')
            ->where(fn (Builder $q) => $q->where('_deleted', 0)->orWhereNull('_deleted'))
            ->whereIn('sale_id', (clone $sales)->select('sales.id'))
            ->sum('total_refunded');

        return [
            'sales' => (int) ($row->sales_count ?? 0),
            'revenue' => round((float) ($row->gross ?? 0) - $refunds, 2),
        ];
    }

    /**
     * @return array<int, array{name: string, units: float}>
     */
    private function topProducts(Store $store, int $year, bool $credit): array
    {
        return DB::table('sale_items')
            ->leftJoin('products', 'products.id', '=', 'sale_items.product_id')
            ->whereNull('sale_items.deleted_at')
            ->whereNotNull('sale_items.product_id')
            ->whereIn('sale_items.sale_id', $this->completedSales($store, $year, $credit)->select('sales.id'))
            ->groupBy('sale_items.product_id')
            ->selectRaw('COALESCE(MAX(products.name), MAX(sale_items.product_name)) as name, SUM(sale_items.quantity) as units')
            ->orderByDesc('units')
            ->orderBy('name')
            ->limit(3)
            ->get()
            ->filter(fn ($row) => $row->name !== null && (float) $row->units > 0)
            ->map(fn ($row) => ['name' => (string) $row->name, 'units' => (float) $row->units])
            ->values()
            ->all();
    }

    /**
     * @return array{date: string, revenue: float}|null
     */
    private function bestDay(Store $store, int $year, bool $credit): ?array
    {
        $row = $this->completedSales($store, $year, $credit)
            ->selectRaw($this->localExpression('day').' as sale_day, SUM('.self::RECEIVED_AMOUNT.') as revenue')
            ->groupBy('sale_day')
            ->orderByDesc('revenue')
            ->first();

        return $row ? [
            'date' => Carbon::parse($row->sale_day)->format('d/m/Y'),
            'revenue' => (float) $row->revenue,
        ] : null;
    }

    /**
     * @return array{name: string, sales: int}|null
     */
    private function busiestMonth(Store $store, int $year, bool $credit): ?array
    {
        $row = $this->completedSales($store, $year, $credit)
            ->selectRaw($this->localExpression('month').' as sale_month, COUNT(*) as sales_count')
            ->groupBy('sale_month')
            ->orderByDesc('sales_count')
            ->first();

        return $row ? [
            'name' => Carbon::create($year, (int) $row->sale_month, 1)->format('F'),
            'sales' => (int) $row->sales_count,
        ] : null;
    }

    private function localExpression(string $part): string
    {
        $offset = (int) Carbon::now(self::TIMEZONE)->getOffset();

        if (DB::connection()->getDriverName() === 'sqlite') {
            return $part === 'month'
                ? "CAST(STRFTIME('%m', sales.created_at, '{$offset} seconds') AS INTEGER)"
                : "DATE(sales.created_at, '{$offset} seconds')";
        }

        return $part === 'month'
            ? "MONTH(sales.created_at + INTERVAL {$offset} SECOND)"
            : "DATE(sales.created_at + INTERVAL {$offset} SECOND)";
    }
}
