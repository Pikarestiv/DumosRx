<?php

namespace Tests\Feature\Admin;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use PHPUnit\Framework\Attributes\Test;
use Tests\Feature\Concerns\BuildsStoreActivity;
use Tests\TestCase;

class AdminStoreActivityTest extends TestCase
{
    use BuildsStoreActivity;
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpStoreActivity();
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    private function at(string $time): Carbon
    {
        return Carbon::parse("2026-12-24 {$time}", 'UTC');
    }

    #[Test]
    public function one_sale_and_every_row_it_wrote_is_one_event(): void
    {
        $this->sale($this->owner, $this->at('09:00:00'));

        $events = $this->events($this->activity($this->superAdmin)->assertOk());

        $this->assertCount(1, $events);
        $this->assertSame(['sales', 'sales', 1], [$events[0]['type'], $events[0]['kind'], $events[0]['count']]);
    }

    #[Test]
    public function a_sign_in_between_sales_splits_the_run_under_all_but_not_under_sales(): void
    {
        $this->sale($this->owner, $this->at('09:00:00'));
        $this->pushed('LOGIN', 'users', $this->owner, $this->at('09:05:00'));
        $this->sale($this->owner, $this->at('09:10:00'));

        $all = $this->events($this->activity($this->superAdmin)->assertOk());
        $sales = $this->events($this->activity($this->superAdmin, '?kind=sales')->assertOk());

        $this->assertSame(['sales', 'signed_in', 'sales'], array_column($all, 'type'));
        $this->assertSame([2], array_column($sales, 'count'));
    }

    #[Test]
    public function sales_either_side_of_store_local_midnight_fall_on_two_days(): void
    {
        $this->store->update(['timezone' => 'Africa/Lagos']);
        $this->sale($this->owner, Carbon::parse('2026-12-23 22:30:00', 'UTC'));
        $this->sale($this->owner, Carbon::parse('2026-12-23 23:30:00', 'UTC'));

        $days = $this->activity($this->superAdmin)->assertOk()->json('days');

        $this->assertSame(['2026-12-24', '2026-12-23'], array_column($days, 'date'));
        $this->assertSame('00:30', $days[0]['events'][0]['start_time']);
    }

    #[Test]
    public function a_utc_store_keeps_the_same_two_sales_on_one_day(): void
    {
        $this->sale($this->owner, Carbon::parse('2026-12-23 22:30:00', 'UTC'));
        $this->sale($this->owner, Carbon::parse('2026-12-23 23:30:00', 'UTC'));

        $response = $this->activity($this->superAdmin)->assertOk();

        $this->assertSame(['2026-12-23'], array_column($response->json('days'), 'date'));
        $this->assertSame(['UTC', '2026-12-24'], [$response->json('time_zone'), $response->json('store_today')]);
        $this->assertSame(['22:30', '23:30', 2], [
            $response->json('days.0.events.0.start_time'), $response->json('days.0.events.0.end_time'), $response->json('days.0.events.0.count'),
        ]);
    }

    #[Test]
    public function legacy_sales_without_a_correlation_id_still_count_once_each(): void
    {
        $this->sale($this->owner, $this->at('09:00:00'), correlated: false);
        $this->sale($this->owner, $this->at('09:01:00'), correlated: false);

        $events = $this->events($this->activity($this->superAdmin)->assertOk());

        $this->assertSame([['sales', 2]], array_map(fn ($e) => [$e['type'], $e['count']], $events));
    }

    #[Test]
    public function a_stock_count_absorbs_its_adjustment_rows(): void
    {
        $count = (string) \Illuminate\Support\Str::uuid();
        foreach (range(1, 3) as $_) {
            $this->pushed('INSERT', 'stock_audits', $this->owner, $this->at('10:00:00'), ['correlation_id' => $count]);
            $this->pushed('INSERT', 'stock_movements', $this->owner, $this->at('10:00:00'), ['correlation_id' => $count]);
            $this->pushed('UPDATE', 'stock_batches', $this->owner, $this->at('10:00:00'), ['correlation_id' => $count]);
        }

        $events = $this->events($this->activity($this->superAdmin, '?kind=stock')->assertOk());

        $this->assertSame([['stock_count', 3, 'Stock count, 3 products changed']], array_map(fn ($e) => [$e['type'], $e['count'], $e['title']], $events));
    }

    #[Test]
    public function admin_only_rows_show_to_admins_as_people_events(): void
    {
        $this->written('ADMIN_IMPERSONATION', $this->person('platform_admin', 'Tola'), $this->at('11:00:00'));

        $events = $this->events($this->activity($this->superAdmin, '?kind=people')->assertOk());

        $this->assertSame([['admin', 'people']], array_map(fn ($e) => [$e['type'], $e['kind']], $events));
    }

    #[Test]
    public function a_super_admin_actor_stays_hidden_from_a_platform_admin(): void
    {
        $this->written('ADMIN_IMPERSONATION', $this->superAdmin, $this->at('11:00:00'));
        $this->pushed('LOGIN', 'users', $this->owner, $this->at('10:00:00'));

        $events = $this->events($this->activity($this->person('platform_admin', 'Tola'))->assertOk());

        $this->assertSame(['signed_in'], array_column($events, 'type'));
    }

    #[Test]
    public function api_errors_sign_outs_and_other_stores_rows_never_show(): void
    {
        $this->written('CLIENT_API_ERROR', $this->owner, $this->at('09:00:00'));
        $this->pushed('LOGOUT', 'users', $this->owner, $this->at('09:01:00'));
        $this->pushed('LOGIN', 'users', $this->owner, $this->at('09:02:00'), ['store' => $this->storeFor($this->owner)]);

        $response = $this->activity($this->superAdmin)->assertOk();

        $this->assertSame([], $response->json('days'));
        $this->assertNull($response->json('next_cursor'));
    }

    #[Test]
    public function one_hundred_and_twenty_single_events_page_as_fifty_fifty_twenty(): void
    {
        foreach (range(1, 120) as $i) {
            $this->pushed('LOGIN', 'users', $this->owner, $this->at('08:00:00')->addSeconds($i));
        }

        [$ids, $sizes, $cursor] = [[], [], null];
        do {
            $response = $this->activity($this->superAdmin, $cursor ? '?cursor='.urlencode($cursor) : '')->assertOk();
            $page = array_column($this->events($response), 'id');
            $sizes[] = count($page);
            $ids = [...$ids, ...$page];
            $cursor = $response->json('next_cursor');
        } while ($cursor !== null && count($sizes) < 5);

        $this->assertSame([50, 50, 20], $sizes);
        $this->assertCount(120, array_unique($ids));
    }

    #[Test]
    public function a_run_that_straddles_the_fiftieth_event_is_never_split(): void
    {
        foreach (range(1, 10) as $i) {
            $this->pushed('LOGIN', 'users', $this->owner, $this->at('07:00:00')->addSeconds($i));
        }
        foreach (range(1, 5) as $i) {
            $this->sale($this->owner, $this->at('08:00:00')->addMinutes($i), lines: 1);
        }
        foreach (range(1, 49) as $i) {
            $this->pushed('LOGIN', 'users', $this->owner, $this->at('09:00:00')->addSeconds($i));
        }

        $first = $this->activity($this->superAdmin)->assertOk();
        $second = $this->activity($this->superAdmin, '?cursor='.urlencode($first->json('next_cursor')))->assertOk();

        $firstEvents = $this->events($first);
        $this->assertCount(50, $firstEvents);
        $this->assertSame(['sales', 5], [$firstEvents[49]['type'], $firstEvents[49]['count']]);
        $this->assertSame(array_fill(0, 10, 'signed_in'), array_column($this->events($second), 'type'));
    }

    #[Test]
    public function rows_sharing_one_second_page_by_id_without_repeats(): void
    {
        foreach (range(1, 60) as $_) {
            $this->pushed('LOGIN', 'users', $this->owner, $this->at('08:00:00'));
        }

        $first = $this->activity($this->superAdmin)->assertOk();
        $second = $this->activity($this->superAdmin, '?cursor='.urlencode($first->json('next_cursor')))->assertOk();

        $ids = [...array_column($this->events($first), 'id'), ...array_column($this->events($second), 'id')];
        $this->assertSame([50, 10], [count($this->events($first)), count($this->events($second))]);
        $this->assertCount(60, array_unique($ids));
        $this->assertNull($second->json('next_cursor'));
    }

    #[Test]
    public function a_run_longer_than_the_scan_cap_continues_on_the_next_page(): void
    {
        $at = $this->at('06:00:00')->format('Y-m-d H:i:s');
        foreach (array_chunk(range(1, 5010), 500) as $chunk) {
            DB::table('activity_logs')->insert(array_map(fn () => [
                'user_id' => $this->owner->id, 'store_id' => $this->store->id, 'action' => 'INSERT',
                'description' => 'Action: INSERT on sales', 'properties' => json_encode(['table_name' => 'sales', 'record_id' => 'gone']),
                'created_at' => $at, 'updated_at' => $at,
            ], $chunk));
        }

        $first = $this->activity($this->superAdmin)->assertOk();
        $second = $this->activity($this->superAdmin, '?cursor='.urlencode($first->json('next_cursor')))->assertOk();

        $this->assertSame([5000], array_column($this->events($first), 'count'));
        $this->assertSame([10], array_column($this->events($second), 'count'));
        $this->assertNull($second->json('next_cursor'));
    }

    #[Test]
    public function a_garbage_cursor_reads_the_first_page(): void
    {
        $this->pushed('LOGIN', 'users', $this->owner, $this->at('08:00:00'));

        $this->assertCount(1, $this->events($this->activity($this->superAdmin, '?cursor=not-base64%7B')->assertOk()));
        $this->assertCount(1, $this->events($this->activity($this->superAdmin, '?cursor='.base64_encode('["x"]'))->assertOk()));
    }

    #[Test]
    public function an_unknown_kind_is_refused(): void
    {
        $this->activity($this->superAdmin, '?kind=money')->assertStatus(422);
    }

    #[Test]
    public function an_admin_without_view_platform_data_is_forbidden_and_an_unknown_store_is_not_found(): void
    {
        $this->activity($this->adminWith(['view_platform_health']))->assertForbidden();
        $this->actingAs($this->superAdmin)->getJson('/api/v1/admin/stores/no-such-store/activity')->assertNotFound();
    }

    #[Test]
    public function a_platform_admin_with_view_platform_data_can_read_it(): void
    {
        $this->pushed('LOGIN', 'users', $this->owner, $this->at('08:00:00'));

        $this->assertCount(1, $this->events($this->activity($this->adminWith(['view_platform_data']))->assertOk()));
    }
}
