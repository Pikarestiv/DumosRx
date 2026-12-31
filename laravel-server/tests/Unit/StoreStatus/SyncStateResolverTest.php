<?php

namespace Tests\Unit\StoreStatus;

use App\Services\Admin\StoreStatus\DeviceSyncRows;
use App\Services\Admin\StoreStatus\SyncStateResolver;
use Illuminate\Support\Carbon;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

class SyncStateResolverTest extends TestCase
{
    private const NOW = '2026-12-24 12:00:00';

    private static function ago(int $hours): string
    {
        return Carbon::parse(self::NOW, 'UTC')->subHours($hours)->toIso8601String();
    }

    private static function stock(array $over = []): array
    {
        return array_merge([
            'device_id' => 'DRX-1', 'quantity_delta' => 0.0, 'batch_delta' => 0,
            'value_delta' => 0.0, 'server_value_sum' => 1000.0, 'device_value_sum' => 1000.0, 'has_local_copy' => true,
            'stale' => false, 'diverged' => false, 'reported_at' => self::ago(1),
        ], $over);
    }

    private static function table(array $over = []): array
    {
        return array_merge([
            'device_id' => 'DRX-1', 'tables' => [['table' => 'products', 'verdict' => 'agrees']],
            'diverged_tables' => [], 'has_local_copy' => true, 'stale' => false,
            'diverged' => false, 'reported_at' => self::ago(1),
        ], $over);
    }

    private static function queue(array $over = []): array
    {
        return array_merge([
            'device_id' => 'DRX-1', 'queue_depth' => 0, 'stuck_count' => 0, 'reported_at' => self::ago(1),
        ], $over);
    }

    private function resolve(array $queue, array $stock, array $table, ?int $contactHoursAgo = 1): array
    {
        $now = Carbon::parse(self::NOW, 'UTC');
        $contact = $contactHoursAgo === null ? null : $now->copy()->subHours($contactHoursAgo);

        return app(SyncStateResolver::class)->resolve(DeviceSyncRows::merge($queue, $stock, $table), $contact, $now);
    }

    public static function levels(): array
    {
        $stale = ['stale' => true, 'reported_at' => self::ago(60)];

        return [
            'no report rows' => [[], [], [], 'not_measured'],
            'queue report alone measures nothing' => [[self::queue()], [], [], 'not_measured'],
            'one instrument is enough to leave not measured' => [[], [], [self::table()], 'agrees'],
            'every device settled' => [[], [self::stock()], [self::table()], 'agrees'],
            'diverged table' => [[], [self::stock()], [self::table(['diverged' => true, 'diverged_tables' => ['products'], 'tables' => [['table' => 'products', 'verdict' => 'diverged']]])], 'differs'],
            'copy-less device disagreeing is ignored' => [[], [self::stock()], [self::table(['device_id' => 'DRX-8', 'diverged' => false, 'has_local_copy' => false])], 'agrees'],
            'stale device whose last reading agreed' => [[], [self::stock($stale)], [self::table($stale)], 'stopped_reporting'],
            'stale outranks copy-less' => [[], [], [self::table($stale), self::table(['device_id' => 'DRX-2', 'has_local_copy' => false])], 'stopped_reporting'],
            'no device holds a copy' => [[], [self::stock(['has_local_copy' => false])], [self::table(['has_local_copy' => false])], 'no_local_copy'],
            'stock has_local_copy absent is not no copy' => [[], [array_diff_key(self::stock(), ['has_local_copy' => 1])], [], 'agrees'],
            'behind table catches up' => [[], [self::stock()], [self::table(['tables' => [['table' => 'sales', 'verdict' => 'behind']]])], 'catching_up'],
            'syncing table catches up' => [[], [self::stock()], [self::table(['tables' => [['table' => 'sales', 'verdict' => 'syncing']]])], 'catching_up'],
            'disagreement outranks catching up' => [[], [], [
                self::table(['diverged' => true, 'diverged_tables' => ['sales'], 'tables' => [['table' => 'sales', 'verdict' => 'diverged']]]),
                self::table(['device_id' => 'DRX-2', 'tables' => [['table' => 'sales', 'verdict' => 'behind']]]),
            ], 'differs'],
            'measurable disagreement outranks a remembered one' => [[], [], [
                self::table(['diverged' => true, 'diverged_tables' => ['sales'], 'tables' => [['table' => 'sales', 'verdict' => 'diverged']]]),
                self::table(array_merge($stale, ['device_id' => 'DRX-9', 'tables' => [['table' => 'sales', 'verdict' => 'diverged']]])),
            ], 'differs'],
        ];
    }

    #[Test]
    #[DataProvider('levels')]
    public function it_resolves_the_level_ported_from_the_web_verdict(array $queue, array $stock, array $table, string $level): void
    {
        $this->assertSame($level, $this->resolve($queue, $stock, $table)['level']);
    }

    #[Test]
    public function a_stuck_device_is_red_and_its_records_and_stock_wait_until_it_sends(): void
    {
        $now = Carbon::parse(self::NOW, 'UTC');
        $rows = DeviceSyncRows::merge(
            [self::queue(['stuck_count' => 214, 'queue_depth' => 300])],
            [self::stock(['diverged' => true, 'quantity_delta' => 5.0, 'value_delta' => 900.0])],
            [self::table(['diverged' => true, 'diverged_tables' => ['sales']])],
        );

        $device = app(SyncStateResolver::class)->classify($rows[0], $now);
        $state = $this->resolve(
            [self::queue(['stuck_count' => 214, 'queue_depth' => 300])],
            [self::stock(['diverged' => true, 'quantity_delta' => 5.0, 'value_delta' => 900.0])],
            [self::table(['diverged' => true, 'diverged_tables' => ['sales']])],
        );

        $this->assertSame('after_it_sends', $device['stock']);
        $this->assertSame('after_it_sends', $device['records']);
        $this->assertSame(['stuck', 'red', '214 stuck'], [$state['level'], $state['tone'], $state['badge']]);
        $this->assertSame(0, $state['counts']['red_devices']);
        $this->assertSame(0, $state['counts']['amber_devices']);
        $this->assertSame(1, $state['counts']['stuck_devices']);
        $this->assertSame(214, $state['counts']['stuck_changes']);
    }

    public static function stockThresholds(): array
    {
        return [
            'units only, value 0' => [['quantity_delta' => 3.0, 'value_delta' => 0.0], 'amber', 'differs'],
            'value exactly 1%' => [['value_delta' => -10.0, 'server_value_sum' => 1000.0], 'amber', 'differs'],
            'value above 1%' => [['value_delta' => 10.01, 'server_value_sum' => 1000.0], 'red', 'stock_differs_red'],
            'value exactly 1% of the larger device side' => [['value_delta' => 10.0, 'server_value_sum' => 990.0, 'device_value_sum' => 1000.0], 'amber', 'differs'],
            'empty cloud, device holds the value' => [['value_delta' => 500.0, 'server_value_sum' => 0.0, 'device_value_sum' => 500.0], 'red', 'stock_differs_red'],
            'oversold cloud below zero' => [['value_delta' => 300.0, 'server_value_sum' => -200.0, 'device_value_sum' => 100.0], 'red', 'stock_differs_red'],
            'both values 0' => [['quantity_delta' => 3.0, 'value_delta' => 0.0, 'server_value_sum' => 0.0, 'device_value_sum' => 0.0], 'amber', 'differs'],
            'value delta unknown' => [['value_delta' => null, 'server_value_sum' => 1000.0, 'device_value_sum' => null], 'amber', 'differs'],
        ];
    }

    #[Test]
    #[DataProvider('stockThresholds')]
    public function stock_differences_are_red_only_above_one_percent_of_a_known_value(array $over, string $verdict, string $level): void
    {
        $stock = self::stock(array_merge(['diverged' => true, 'batch_delta' => 1], $over));
        $rows = DeviceSyncRows::merge([], [$stock], []);
        $state = $this->resolve([], [$stock], []);

        $this->assertSame($verdict, app(SyncStateResolver::class)->classify($rows[0], Carbon::parse(self::NOW, 'UTC'))['stock']);
        $this->assertSame($level, $state['level']);
        $this->assertSame('1 differ', $state['badge']);
    }

    #[Test]
    public function the_badge_counts_differing_devices_once_across_both_instruments(): void
    {
        $state = $this->resolve([], [
            self::stock(['diverged' => true, 'batch_delta' => 1, 'value_delta' => 50.0]),
            self::stock(['device_id' => 'DRX-2', 'diverged' => true, 'batch_delta' => 1]),
        ], [
            self::table(['diverged' => true, 'diverged_tables' => ['sales']]),
            self::table(['device_id' => 'DRX-3', 'diverged' => true, 'diverged_tables' => ['sales']]),
        ]);

        $this->assertSame('stock_differs_red', $state['level']);
        $this->assertSame([1, 2], [$state['counts']['red_devices'], $state['counts']['amber_devices']]);
        $this->assertSame('3 differ', $state['badge']);
        $this->assertTrue($state['table_check_blind_spot']);
    }

    #[Test]
    public function devices_past_fourteen_days_leave_the_badge_and_sum_their_unsent_changes(): void
    {
        $justInside = (13 * 24) + 23;
        $justPast = (14 * 24) + 1;

        $state = $this->resolve([
            self::queue(['device_id' => 'DRX-OLD', 'stuck_count' => 7, 'queue_depth' => 40, 'reported_at' => self::ago($justPast)]),
            self::queue(['device_id' => 'DRX-OLDER', 'queue_depth' => 2, 'reported_at' => self::ago($justPast + 100)]),
            self::queue(['device_id' => 'DRX-LATE', 'stuck_count' => 3, 'queue_depth' => 9, 'reported_at' => self::ago($justInside)]),
        ], [], []);

        $this->assertSame('3 stuck', $state['badge']);
        $this->assertSame(3, $state['counts']['devices']);
        $this->assertSame(1, $state['counts']['reporting']);
        $this->assertSame(2, $state['counts']['stopped_devices']);
        $this->assertSame(42, $state['counts']['unsent_on_stopped']);
        $this->assertSame(3, $state['counts']['stuck_changes']);
    }

    #[Test]
    public function a_device_that_stopped_while_disagreeing_stays_counted(): void
    {
        $state = $this->resolve([], [
            self::stock(['device_id' => 'DRX-9', 'stale' => true, 'quantity_delta' => 4.0, 'reported_at' => self::ago(72)]),
            self::stock(['device_id' => 'DRX-2', 'stale' => true, 'reported_at' => self::ago(72)]),
        ], [
            self::table(['device_id' => 'DRX-7', 'stale' => true, 'reported_at' => self::ago(72), 'tables' => [['table' => 'sales', 'verdict' => 'diverged']]]),
            self::table(['device_id' => 'DRX-6', 'stale' => true, 'has_local_copy' => false, 'reported_at' => self::ago(72), 'tables' => [['table' => 'sales', 'verdict' => 'diverged']]]),
        ]);

        $this->assertSame('stopped_reporting', $state['level']);
        $this->assertSame(2, $state['counts']['stale_disagreeing']);
        $this->assertNull($state['badge']);
    }

    #[Test]
    public function no_contact_reads_offline_but_stuck_still_wins(): void
    {
        $this->assertSame('offline', $this->resolve([], [self::stock()], [self::table()], null)['level']);
        $this->assertSame('offline', $this->resolve([], [self::stock()], [self::table()], 25)['level']);
        $this->assertSame('agrees', $this->resolve([], [self::stock()], [self::table()], 24)['level']);
        $this->assertSame('offline', $this->resolve([], [], [self::table(['tables' => [['table' => 'sales', 'verdict' => 'behind']]])], null)['level']);
        $this->assertSame('stuck', $this->resolve([self::queue(['stuck_count' => 1])], [], [], null)['level']);
        $this->assertSame('differs', $this->resolve([], [], [self::table(['diverged' => true])], null)['level']);
    }

    #[Test]
    public function contact_and_presentation_ride_with_the_level(): void
    {
        $state = $this->resolve([], [self::stock()], [self::table()], 2);

        $this->assertSame(['agrees', 'green', 'Agrees', null], [$state['level'], $state['tone'], $state['label'], $state['badge']]);
        $this->assertSame(self::ago(2), $state['contact_at']);
        $this->assertNull($this->resolve([], [], [], null)['contact_at']);
    }
}
