<?php

namespace Tests\Unit\StoreStatus;

use App\Services\Admin\StoreStatus\DeviceSyncRows;
use PHPUnit\Framework\Attributes\Test;
use PHPUnit\Framework\TestCase;

class DeviceSyncRowsTest extends TestCase
{
    #[Test]
    public function it_merges_the_three_reports_by_device_and_keeps_the_newest_report_time(): void
    {
        $rows = DeviceSyncRows::merge(
            [['device_id' => 'DRX-A', 'stuck_count' => 2, 'reported_at' => '2026-12-20T10:00:00+00:00']],
            [
                ['device_id' => 'DRX-A', 'diverged' => false, 'reported_at' => '2026-12-22T09:00:00+00:00'],
                ['device_id' => 'DRX-B', 'diverged' => true, 'reported_at' => '2026-12-23T08:00:00+00:00'],
            ],
            [
                ['device_id' => 'DRX-A', 'diverged' => false, 'reported_at' => '2026-12-21T10:00:00+00:00'],
                ['device_id' => 'DRX-C', 'diverged' => false, 'reported_at' => '2026-12-19T07:00:00+00:00'],
            ],
        );

        $byId = array_column($rows, null, 'device_id');

        $this->assertSame(['DRX-A', 'DRX-B', 'DRX-C'], array_keys($byId));
        $this->assertSame(2, $byId['DRX-A']['queue']['stuck_count']);
        $this->assertTrue($byId['DRX-B']['stock']['diverged']);
        $this->assertSame('2026-12-22T09:00:00+00:00', $byId['DRX-A']['last_report_at']);
        $this->assertNull($byId['DRX-B']['queue']);
        $this->assertNull($byId['DRX-B']['table']);
        $this->assertNull($byId['DRX-C']['queue']);
        $this->assertNull($byId['DRX-C']['stock']);
        $this->assertSame('2026-12-19T07:00:00+00:00', $byId['DRX-C']['last_report_at']);
    }

    #[Test]
    public function the_newest_time_is_compared_as_an_instant_not_as_text(): void
    {
        $rows = DeviceSyncRows::merge(
            [['device_id' => 'DRX-A', 'reported_at' => '2026-12-22T23:30:00+00:00']],
            [['device_id' => 'DRX-A', 'reported_at' => '2026-12-23T00:10:00+01:00']],
            [],
        );

        $this->assertSame('2026-12-22T23:30:00+00:00', $rows[0]['last_report_at']);
    }

    #[Test]
    public function no_reports_merge_to_no_devices(): void
    {
        $this->assertSame([], DeviceSyncRows::merge([], [], []));
    }
}
