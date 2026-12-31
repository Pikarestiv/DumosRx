<?php

namespace App\Services\Admin\StoreStatus;

use Carbon\CarbonInterface;

final class SellingDays
{
    /**
     * @param  iterable<CarbonInterface>  $saleTimes
     * @return list<int> Carbon dayOfWeek values, 0 = Sunday
     */
    public static function weekdays(iterable $saleTimes, CarbonInterface $now, string $timezone): array
    {
        $today = $now->copy()->setTimezone($timezone)->startOfDay();
        $windowStart = $today->copy()->subWeeks((int) config('store_status.selling_weekday_window_weeks'));
        $datesByWeekday = [];

        foreach ($saleTimes as $saleTime) {
            $local = $saleTime->copy()->setTimezone($timezone);

            if ($local->gte($windowStart) && $local->lt($today)) {
                $datesByWeekday[$local->dayOfWeek][$local->toDateString()] = true;
            }
        }

        $minWeeks = (int) config('store_status.selling_weekday_min_weeks');
        $weekdays = array_keys(array_filter($datesByWeekday, fn (array $dates) => count($dates) >= $minWeeks));
        sort($weekdays);

        return $weekdays === [] ? range(0, 6) : $weekdays;
    }

    /** @param list<int> $weekdays */
    public static function missedSince(CarbonInterface $lastSale, array $weekdays, CarbonInterface $now, string $timezone): int
    {
        $first = $lastSale->copy()->setTimezone($timezone)->startOfDay()->addDay();
        $today = $now->copy()->setTimezone($timezone)->startOfDay();

        if ($first->gte($today)) {
            return 0;
        }

        $days = (int) round($first->diffInDays($today));
        $fullWeeks = intdiv($days, 7);
        $missed = $fullWeeks * count($weekdays);

        for ($offset = $fullWeeks * 7; $offset < $days; $offset++) {
            if (in_array($first->copy()->addDays($offset)->dayOfWeek, $weekdays, true)) {
                $missed++;
            }
        }

        return $missed;
    }
}
