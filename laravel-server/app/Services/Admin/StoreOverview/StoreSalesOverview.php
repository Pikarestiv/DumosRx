<?php

namespace App\Services\Admin\StoreOverview;

use App\Models\Store;
use App\Services\Admin\StoreStatus\StoreOperatingStatus;
use App\Support\LocalDaySql;
use Carbon\CarbonInterface;
use Illuminate\Support\Carbon;

class StoreSalesOverview
{
    private const DAYS = 30;

    private const MONTHS = 6;

    public function __construct(private StoreOperatingStatus $status) {}

    /** @return array<string, mixed> */
    public function forStore(Store $store, ?string $asOf, bool $includeMoney, float $stockAtCost): array
    {
        $now = now();
        $timezone = $this->status->timezone($store);
        $localToday = $now->copy()->setTimezone($timezone)->startOfDay();
        $windows = $this->windows($store, $localToday->copy()->utc(), $now);
        $allTime = $this->status->salesQuery($store)
            ->selectRaw('COUNT(*) as sales_count, COALESCE(SUM(total_amount), 0) as amount, MIN(created_at) as first_sale_at')
            ->first();

        $overview = [
            'timezone' => $timezone,
            'as_of' => $asOf,
            'today' => $this->figure($windows['today'], $includeMoney),
            'last_30' => $this->figure($windows['last'], $includeMoney, true),
            'all_time' => [
                ...$this->figure(['count' => (int) ($allTime->sales_count ?? 0), 'amount' => (float) ($allTime->amount ?? 0)], $includeMoney),
                'first_sale_at' => $allTime?->first_sale_at ? Carbon::parse($allTime->first_sale_at, 'UTC')->toIso8601String() : null,
            ],
            'daily' => $this->daily($store, $timezone, $localToday),
            'monthly' => $this->monthly($store, $timezone, $localToday),
            'count_change_pct' => $windows['previous_count'] > 0
                ? round(($windows['last']['count'] - $windows['previous_count']) / $windows['previous_count'] * 100, 1)
                : null,
        ];

        if ($includeMoney) {
            $overview['stock_at_cost'] = $stockAtCost;
        }

        return $overview;
    }

    /** @return array{today: array{count: int, amount: float}, last: array{count: int, amount: float}, previous_count: int} */
    private function windows(Store $store, CarbonInterface $todayStart, CarbonInterface $now): array
    {
        $days = (int) config('store_status.sales_count_days');
        $lastStart = $now->copy()->subDays($days)->toDateTimeString();
        $previousStart = $now->copy()->subDays($days * 2)->toDateTimeString();
        $today = $todayStart->toDateTimeString();

        $row = $this->status->salesQuery($store)
            ->where('created_at', '>=', $previousStart)
            ->selectRaw('SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) as today_count', [$today])
            ->selectRaw('COALESCE(SUM(CASE WHEN created_at >= ? THEN total_amount ELSE 0 END), 0) as today_amount', [$today])
            ->selectRaw('SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) as last_count', [$lastStart])
            ->selectRaw('COALESCE(SUM(CASE WHEN created_at >= ? THEN total_amount ELSE 0 END), 0) as last_amount', [$lastStart])
            ->selectRaw('SUM(CASE WHEN created_at < ? THEN 1 ELSE 0 END) as previous_count', [$lastStart])
            ->first();

        return [
            'today' => ['count' => (int) ($row->today_count ?? 0), 'amount' => (float) ($row->today_amount ?? 0)],
            'last' => ['count' => (int) ($row->last_count ?? 0), 'amount' => (float) ($row->last_amount ?? 0)],
            'previous_count' => (int) ($row->previous_count ?? 0),
        ];
    }

    /** @param array{count: int, amount: float} $totals */
    private function figure(array $totals, bool $includeMoney, bool $withAverage = false): array
    {
        if (! $includeMoney) {
            return ['count' => $totals['count']];
        }

        return [
            ...$totals,
            ...($withAverage ? ['average' => $totals['count'] > 0 ? round($totals['amount'] / $totals['count'], 2) : null] : []),
        ];
    }

    /** @return list<array{date: string, count: int}> */
    private function daily(Store $store, string $timezone, CarbonInterface $localToday): array
    {
        $start = $localToday->copy()->subDays(self::DAYS - 1);
        $counts = $this->countsBy($store, LocalDaySql::date($timezone), $start);

        return array_map(function (int $offset) use ($start, $counts) {
            $date = $start->copy()->addDays($offset)->format('Y-m-d');

            return ['date' => $date, 'count' => $counts[$date] ?? 0];
        }, range(0, self::DAYS - 1));
    }

    /** @return list<array{month: string, count: int}> */
    private function monthly(Store $store, string $timezone, CarbonInterface $localToday): array
    {
        $start = $localToday->copy()->startOfMonth()->subMonths(self::MONTHS - 1);
        $counts = $this->countsBy($store, 'SUBSTR('.LocalDaySql::date($timezone).', 1, 7)', $start);

        return array_map(function (int $offset) use ($start, $counts) {
            $month = $start->copy()->addMonths($offset)->format('Y-m');

            return ['month' => $month, 'count' => $counts[$month] ?? 0];
        }, range(0, self::MONTHS - 1));
    }

    /** @return array<string, int> */
    private function countsBy(Store $store, string $bucketSql, CarbonInterface $localStart): array
    {
        return $this->status->salesQuery($store)
            ->where('created_at', '>=', $localStart->copy()->utc()->toDateTimeString())
            ->selectRaw("{$bucketSql} as bucket, COUNT(*) as sales_count")
            ->groupBy('bucket')
            ->pluck('sales_count', 'bucket')
            ->map(fn ($count) => (int) $count)
            ->all();
    }
}
