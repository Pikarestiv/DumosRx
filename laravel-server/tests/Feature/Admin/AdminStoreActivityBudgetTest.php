<?php

namespace Tests\Feature\Admin;

use App\Services\Admin\StoreActivity\StoreActivityFeed;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use PHPUnit\Framework\Attributes\Test;
use Tests\Feature\Concerns\BuildsStoreActivity;
use Tests\TestCase;

class AdminStoreActivityBudgetTest extends TestCase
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

    private function saleRows(int $count, string $at): void
    {
        foreach (array_chunk(range(1, $count), 500) as $chunk) {
            DB::table('activity_logs')->insert(array_map(fn () => [
                'user_id' => $this->owner->id, 'store_id' => $this->store->id, 'action' => 'INSERT',
                'description' => 'Action: INSERT on sales', 'properties' => json_encode(['table_name' => 'sales', 'record_id' => 'gone']),
                'created_at' => $at, 'updated_at' => $at,
            ], $chunk));
        }
    }

    private function next($response, string $query = ''): \Illuminate\Testing\TestResponse
    {
        return $this->activity($this->superAdmin, '?cursor='.urlencode($response->json('next_cursor')).$query)->assertOk();
    }

    #[Test]
    public function a_filtered_page_keeps_reading_past_many_unmatched_rows_until_it_finds_an_event(): void
    {
        $this->pushed('LOGIN', 'users', $this->owner, Carbon::parse('2026-12-24 05:00:00', 'UTC'));
        $this->saleRows(6000, '2026-12-24 06:00:00');

        $page = $this->activity($this->superAdmin, '?kind=people')->assertOk();

        $this->assertSame(['signed_in'], array_column($this->events($page), 'type'));
        $this->assertSame([null, false], [$page->json('next_cursor'), $page->json('truncated')]);
    }

    #[Test]
    public function a_filtered_page_with_nothing_in_its_read_budget_says_it_is_truncated_and_the_next_page_continues(): void
    {
        $this->pushed('LOGIN', 'users', $this->owner, Carbon::parse('2026-12-24 05:00:00', 'UTC'));
        $this->saleRows(StoreActivityFeed::READ_BUDGET + 10, '2026-12-24 06:00:00');

        $first = $this->activity($this->superAdmin, '?kind=people')->assertOk();
        $second = $this->next($first, '&kind=people');

        $this->assertSame([[], true], [$first->json('days'), $first->json('truncated')]);
        $this->assertNotNull($first->json('next_cursor'));
        $this->assertSame(['signed_in'], array_column($this->events($second), 'type'));
        $this->assertSame([null, false], [$second->json('next_cursor'), $second->json('truncated')]);
    }

    #[Test]
    public function a_run_longer_than_the_read_budget_continues_on_the_next_page(): void
    {
        $this->saleRows(StoreActivityFeed::READ_BUDGET + 10, '2026-12-24 06:00:00');

        $first = $this->activity($this->superAdmin)->assertOk();
        $second = $this->next($first);

        $this->assertSame([[StoreActivityFeed::READ_BUDGET], true], [array_column($this->events($first), 'count'), $first->json('truncated')]);
        $this->assertSame([[10], false], [array_column($this->events($second), 'count'), $second->json('truncated')]);
        $this->assertNull($second->json('next_cursor'));
    }

    #[Test]
    public function before_the_index_migration_runs_a_page_reads_a_smaller_budget_and_still_continues(): void
    {
        Schema::table('activity_logs', fn (Blueprint $table) => $table->dropIndex(['store_id', 'created_at']));
        $this->pushed('LOGIN', 'users', $this->owner, Carbon::parse('2026-12-24 05:00:00', 'UTC'));
        $this->saleRows(StoreActivityFeed::UNINDEXED_READ_BUDGET + 10, '2026-12-24 06:00:00');

        $first = $this->activity($this->superAdmin)->assertOk();
        $second = $this->next($first);

        $this->assertSame([[StoreActivityFeed::UNINDEXED_READ_BUDGET], true], [array_column($this->events($first), 'count'), $first->json('truncated')]);
        $this->assertSame([['sales', 10], ['signed_in', 1]], array_map(fn ($e) => [$e['type'], $e['count']], $this->events($second)));
        $this->assertFalse($second->json('truncated'));
    }
}
