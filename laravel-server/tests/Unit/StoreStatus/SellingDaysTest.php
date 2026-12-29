<?php

namespace Tests\Unit\StoreStatus;

use App\Services\Admin\StoreStatus\SellingDays;
use Carbon\CarbonInterface;
use Illuminate\Support\Carbon;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

class SellingDaysTest extends TestCase
{
    private const LAGOS = 'Africa/Lagos';

    private function lagos(string $local): Carbon
    {
        return Carbon::parse($local, self::LAGOS)->utc();
    }

    /** @return list<CarbonInterface> */
    private function dailySales(Carbon $now, array $openWeekdays): array
    {
        $sales = [];

        for ($daysAgo = 1; $daysAgo <= 28; $daysAgo++) {
            $day = $now->copy()->setTimezone(self::LAGOS)->startOfDay()->subDays($daysAgo)->setTime(10, 0);

            if (in_array($day->dayOfWeek, $openWeekdays, true)) {
                $sales[] = $day->copy()->utc();
            }
        }

        return $sales;
    }

    #[Test]
    public function a_store_closed_on_sundays_has_missed_nothing_between_saturday_and_monday(): void
    {
        $monday = $this->lagos('2026-12-21 09:00');
        $weekdays = SellingDays::weekdays($this->dailySales($monday, [1, 2, 3, 4, 5, 6]), $monday, self::LAGOS);

        $this->assertSame([1, 2, 3, 4, 5, 6], $weekdays);
        $this->assertSame(0, SellingDays::missedSince($this->lagos('2026-12-19 17:00'), $weekdays, $monday, self::LAGOS));
    }

    #[Test]
    public function an_every_day_seller_misses_each_day_since_its_last_sale(): void
    {
        $monday = $this->lagos('2026-12-21 09:00');
        $weekdays = SellingDays::weekdays($this->dailySales($monday, [0, 1, 2, 3, 4, 5, 6]), $monday, self::LAGOS);

        $this->assertSame([0, 1, 2, 3, 4, 5, 6], $weekdays);
        $this->assertSame(3, SellingDays::missedSince($this->lagos('2026-12-17 15:00'), $weekdays, $monday, self::LAGOS));
        $this->assertSame(24, SellingDays::missedSince($this->lagos('2026-11-26 15:00'), $weekdays, $monday, self::LAGOS));
    }

    #[Test]
    public function a_long_gap_counts_only_the_selling_weekdays_in_it(): void
    {
        $monday = $this->lagos('2026-12-21 09:00');

        $this->assertSame(6, SellingDays::missedSince($this->lagos('2026-12-04 12:00'), [1, 3, 5], $monday, self::LAGOS));
    }

    #[Test]
    public function without_a_pattern_every_weekday_counts(): void
    {
        $now = $this->lagos('2026-12-24 12:00');

        $this->assertSame([0, 1, 2, 3, 4, 5, 6], SellingDays::weekdays([], $now, self::LAGOS));
        $this->assertSame([0, 1, 2, 3, 4, 5, 6], SellingDays::weekdays([$this->lagos('2026-12-22 10:00')], $now, self::LAGOS));
    }

    #[Test]
    public function a_weekday_needs_sales_in_two_of_the_last_four_weeks(): void
    {
        $thursday = $this->lagos('2026-12-24 12:00');
        $sales = [
            $this->lagos('2026-12-21 10:00'), $this->lagos('2026-12-14 10:00'), $this->lagos('2026-12-14 16:00'),
            $this->lagos('2026-12-22 10:00'), $this->lagos('2026-12-22 18:00'),
            $this->lagos('2026-11-25 10:00'), $this->lagos('2026-11-18 10:00'),
            $this->lagos('2026-12-24 08:00'), $this->lagos('2026-12-17 08:00'),
        ];

        $this->assertSame([1], SellingDays::weekdays($sales, $thursday, self::LAGOS));
    }

    #[Test]
    public function today_is_never_counted_as_missed(): void
    {
        $lateToday = $this->lagos('2026-12-24 23:59');
        $everyDay = [0, 1, 2, 3, 4, 5, 6];

        $this->assertSame(0, SellingDays::missedSince($this->lagos('2026-12-23 08:00'), $everyDay, $lateToday, self::LAGOS));
        $this->assertSame(0, SellingDays::missedSince($this->lagos('2026-12-24 08:00'), $everyDay, $lateToday, self::LAGOS));
        $this->assertSame(1, SellingDays::missedSince($this->lagos('2026-12-22 08:00'), $everyDay, $lateToday, self::LAGOS));
    }

    #[Test]
    public function a_sale_just_after_lagos_midnight_lands_on_the_lagos_day(): void
    {
        $thursday = $this->lagos('2026-12-24 12:00');
        $sundaysAtHalfPastMidnight = [$this->lagos('2026-12-20 00:30'), $this->lagos('2026-12-13 00:30')];

        $this->assertSame([0], SellingDays::weekdays($sundaysAtHalfPastMidnight, $thursday, self::LAGOS));
        $this->assertSame([6], SellingDays::weekdays($sundaysAtHalfPastMidnight, $thursday, 'UTC'));
        $this->assertSame(3, SellingDays::missedSince($this->lagos('2026-12-21 00:30'), [0, 1, 2, 3, 4, 5, 6], $this->lagos('2026-12-24 12:00'), 'UTC'));
        $this->assertSame(2, SellingDays::missedSince($this->lagos('2026-12-21 00:30'), [0, 1, 2, 3, 4, 5, 6], $this->lagos('2026-12-24 12:00'), self::LAGOS));
    }
}
