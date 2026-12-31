<?php

namespace Tests\Feature\Wrapped;

use Carbon\Carbon;
use Illuminate\Console\Scheduling\Event;
use Illuminate\Console\Scheduling\Schedule;
use Tests\TestCase;

class WrappedScheduleTest extends TestCase
{
    private function event(): Event
    {
        $event = collect(app(Schedule::class)->events())
            ->first(fn (Event $event) => str_contains((string) $event->command, 'wrapped:send --all'));
        $this->assertNotNull($event);

        return $event;
    }

    private function runsAt(string $lagosTime): bool
    {
        $this->travelTo(Carbon::parse($lagosTime, 'Africa/Lagos'));

        return $this->event()->isDue($this->app) && $this->event()->filtersPass($this->app);
    }

    public function test_the_send_runs_in_the_first_ten_lagos_minutes_of_new_years_day_2027_only(): void
    {
        $this->assertSame('Africa/Lagos', $this->event()->timezone);
        $this->assertTrue($this->event()->withoutOverlapping);

        $this->assertTrue($this->runsAt('2027-01-01 00:00'));
        $this->assertTrue($this->runsAt('2027-01-01 00:05'));
        $this->assertTrue($this->runsAt('2027-01-01 00:10'));
        $this->assertFalse($this->runsAt('2027-01-01 00:11'));
        $this->assertFalse($this->runsAt('2026-12-31 23:55'));
        $this->assertFalse($this->runsAt('2027-01-02 00:00'));
        $this->assertFalse($this->runsAt('2028-01-01 00:00'));
    }
}
