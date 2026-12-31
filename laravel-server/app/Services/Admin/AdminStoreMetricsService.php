<?php

namespace App\Services\Admin;

use App\Models\Store;
use App\Support\CurrencyTotals;
use App\Support\LocalDaySql;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

class AdminStoreMetricsService
{
    private const TREND_MONTHS = 6;

    private const RECENT_WINDOW_DAYS = 30;

    public function businessMetrics(Store $store): array
    {
        $totals = $this->salesQuery($store)
            ->selectRaw('COUNT(*) as order_count')
            ->selectRaw('COALESCE(SUM(total_amount), 0) as revenue')
            ->selectRaw('MIN(created_at) as first_sale_at')
            ->selectRaw('MAX(created_at) as last_sale_at')
            ->first();

        $orderCount = (int) ($totals->order_count ?? 0);
        $revenue = (float) ($totals->revenue ?? 0);

        $windowStart = now()->subDays(self::RECENT_WINDOW_DAYS);
        $previousStart = now()->subDays(self::RECENT_WINDOW_DAYS * 2);

        $current = $this->windowTotals($store, $windowStart, null);
        $previous = $this->windowTotals($store, $previousStart, $windowStart);

        return [
            'revenue_raw' => $revenue,
            'revenue' => $this->money($store, $revenue),
            'order_count' => $orderCount,
            'average_order_value' => $this->money($store, $orderCount > 0 ? $revenue / $orderCount : 0),
            'average_order_value_raw' => $orderCount > 0 ? round($revenue / $orderCount, 2) : 0.0,
            'active_days' => $this->activeDays($store),
            'days_since_registration' => $store->created_at
                ? (int) $store->created_at->diffInDays(now())
                : 0,
            'first_sale_at' => $this->humanDate($totals->first_sale_at ?? null),
            'last_sale_at' => $this->humanDate($totals->last_sale_at ?? null),
            'window_days' => self::RECENT_WINDOW_DAYS,
            'revenue_last_window' => $this->money($store, $current['revenue']),
            'orders_last_window' => $current['orders'],
            'revenue_growth_pct' => $this->growth($previous['revenue'], $current['revenue']),
            'order_growth_pct' => $this->growth($previous['orders'], $current['orders']),
            'monthly_trend' => $this->monthlyTrend($store),
        ];
    }

    public function salesQuery(Store $store, bool $creditOwnerLegacySales = true)
    {
        return DB::table('sales')->whereNull('sales.deleted_at')->where(function ($q) use ($store, $creditOwnerLegacySales) {
            $q->where('sales.store_id', $store->id)
                ->orWhere(function ($fallback) use ($store, $creditOwnerLegacySales) {
                    $fallback->whereNull('sales.store_id')
                        ->where(function ($cashierMatch) use ($store, $creditOwnerLegacySales) {
                            $cashierMatch->when($creditOwnerLegacySales, fn ($owner) => $owner->where('sales.cashier_id', $store->user_id))
                                ->orWhereIn('sales.cashier_id', function ($staffIds) use ($store) {
                                    $staffIds->select('id')->from('users')->where('users.store_id', $store->id);
                                });
                        });
                });
        });
    }

    private function windowTotals(Store $store, Carbon $from, ?Carbon $to): array
    {
        $row = $this->salesQuery($store)
            ->where('created_at', '>=', $from)
            ->when($to, fn ($q) => $q->where('created_at', '<', $to))
            ->selectRaw('COUNT(*) as orders')
            ->selectRaw('COALESCE(SUM(total_amount), 0) as revenue')
            ->first();

        return [
            'orders' => (int) ($row->orders ?? 0),
            'revenue' => (float) ($row->revenue ?? 0),
        ];
    }

    private function monthlyTrend(Store $store): array
    {
        $months = [];

        for ($offset = self::TREND_MONTHS - 1; $offset >= 0; $offset--) {
            $start = now()->startOfMonth()->subMonths($offset);
            $end = (clone $start)->addMonth();
            $totals = $this->windowTotals($store, $start, $end);

            $months[] = [
                'label' => $start->format('M Y'),
                'revenue_raw' => $totals['revenue'],
                'revenue' => $this->money($store, $totals['revenue']),
                'orders' => $totals['orders'],
            ];
        }

        return $months;
    }

    private function activeDays(Store $store): int
    {
        $dates = $this->salesQuery($store)
            ->selectRaw(LocalDaySql::date($store->timezone ?: 'UTC').' as sale_day')
            ->groupBy('sale_day')
            ->pluck('sale_day');

        return $dates->count();
    }

    private function growth(float $previous, float $current): ?float
    {
        if ($previous <= 0) {
            return $current > 0 ? null : 0.0;
        }

        return round((($current - $previous) / $previous) * 100, 1);
    }

    public function money(Store $store, float $amount): string
    {
        return CurrencyTotals::format($store->currency, $amount);
    }

    private function humanDate($value): ?string
    {
        return $value ? Carbon::parse($value)->format('M d, Y') : null;
    }
}
