<?php

namespace Tests\Feature;

use App\Models\Store;
use App\Models\SystemConfig;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

class SyncPullAuditLogCursorTest extends TestCase
{
    use RefreshDatabase;

    private const TIED_AT = '2026-12-20 10:00:00';

    private const PAGE_CAP = 40;

    private User $owner;

    private Store $store;

    protected function setUp(): void
    {
        parent::setUp();

        [$this->owner, $this->store] = $this->makeTenant('nest');
        SystemConfig::setVal('subscription_plans', [
            'tiers' => ['free' => ['features' => ['cloud_sync' => true], 'limits' => ['stores' => -1]]],
        ]);
        $this->withoutMiddleware();
    }

    private function makeTenant(string $prefix): array
    {
        $user = User::create([
            'first_name' => ucfirst($prefix), 'last_name' => 'Owner', 'email' => "{$prefix}@dumosrx.com",
            'password' => bcrypt('password'), 'role' => 'admin',
        ]);
        $store = Store::create([
            'user_id' => $user->id, 'name' => "{$prefix} Store", 'slug' => "store-{$prefix}", 'device_id' => "WEB-{$prefix}",
        ]);
        $user->update(['store_id' => $store->id]);

        return [$user, $store];
    }

    private function seedAuditRows(Store $store, array $updatedAts, bool $withClientId = true, array $clientIds = []): void
    {
        $rows = [];
        foreach ($updatedAts as $i => $at) {
            $clientId = $clientIds[$i] ?? ($withClientId ? (string) Str::uuid() : null);
            $rows[] = [
                'user_id' => $store->user_id,
                'store_id' => $store->id,
                'action' => 'PRODUCT_UPDATED',
                'description' => "row {$i}",
                'properties' => json_encode($clientId ? ['client_id' => $clientId] : ['note' => $i]),
                'created_at' => $at,
                'updated_at' => $at,
            ];
        }
        foreach (array_chunk($rows, 200) as $chunk) {
            DB::table('activity_logs')->insert($chunk);
        }
    }

    private function mappedIdsInPullOrder(): array
    {
        return DB::table('activity_logs')->where('store_id', $this->store->id)
            ->orderBy('updated_at')->orderBy('id')->get()
            ->map(fn ($row) => json_decode($row->properties, true)['client_id'] ?? (string) $row->id)
            ->all();
    }

    private function pullAuditPage(?array $cursor, ?int $pageLimit = null): array
    {
        $body = ['last_synced' => [], 'page_cursor' => $cursor ? ['audit_logs' => $cursor] : []];
        if ($pageLimit !== null) {
            $body['page_limit'] = $pageLimit;
        }
        $response = $this->actingAs($this->owner)
            ->postJson('/api/v1/app/sync/pull', $body, ['X-App-Version' => '9.9.9'])
            ->assertOk();

        return [$response->json('changes.audit_logs'), $response->json('has_more.audit_logs')];
    }

    private function pageLikeTheClient(?int $pageLimit = null, ?callable $afterFirstPage = null): array
    {
        $delivered = [];
        $cursor = null;
        for ($pages = 1; $pages <= self::PAGE_CAP; $pages++) {
            [$records, $hasMore] = $this->pullAuditPage($cursor, $pageLimit);
            foreach ($records as $record) {
                $delivered[] = (string) $record['id'];
            }
            if (! $hasMore) {
                return [$pages, $delivered];
            }
            $last = end($records);
            $cursor = ['updated_at' => $last['updated_at'], 'id' => (string) $last['id']];
            if ($pages === 1 && $afterFirstPage) {
                $afterFirstPage($cursor);
            }
        }

        $this->fail('The pull still reported more audit_logs after '.self::PAGE_CAP.' pages; only '
            .count(array_unique($delivered)).' distinct rows arrived.');
    }

    public function test_more_than_a_page_of_tied_rows_with_client_ids_is_walked_once_and_terminates(): void
    {
        [, $otherStore] = $this->makeTenant('other');
        $clientIds = array_map(fn () => (string) Str::uuid(), range(1, 1100));
        $this->seedAuditRows($otherStore, array_fill(0, 1100, self::TIED_AT), true, $clientIds);
        $this->seedAuditRows($this->store, array_fill(0, 1100, self::TIED_AT), true, $clientIds);
        $expected = $this->mappedIdsInPullOrder();

        [$pages, $delivered] = $this->pageLikeTheClient();

        $this->assertSame(3, $pages);
        $this->assertCount(1100, $delivered);
        $this->assertSame($expected, $delivered);
    }

    public function test_tied_rows_without_client_ids_keep_paging_on_the_numeric_id(): void
    {
        $this->seedAuditRows($this->store, array_fill(0, 12, self::TIED_AT), false);
        $expected = $this->mappedIdsInPullOrder();

        [$pages, $delivered] = $this->pageLikeTheClient(5);

        $this->assertSame(3, $pages);
        $this->assertSame($expected, $delivered);
        $this->assertTrue(collect($delivered)->every(fn ($id) => ctype_digit($id)));
    }

    public function test_a_cursor_row_deleted_between_pages_still_delivers_every_remaining_row_and_terminates(): void
    {
        $this->seedAuditRows($this->store, array_fill(0, 12, self::TIED_AT));
        $seeded = $this->mappedIdsInPullOrder();
        $deletedClientId = null;

        [, $delivered] = $this->pageLikeTheClient(5, function (array $cursor) use (&$deletedClientId) {
            $deletedClientId = $cursor['id'];
            DB::table('activity_logs')->where('store_id', $this->store->id)
                ->where('properties', 'like', '%'.$deletedClientId.'%')->delete();
        });

        $remaining = array_values(array_diff($seeded, [$deletedClientId]));
        $this->assertNotNull($deletedClientId);
        $this->assertSame($remaining, array_values(array_intersect($remaining, array_unique($delivered))));
        $this->assertCount(11, array_intersect($remaining, array_unique($delivered)));
    }

    public function test_rows_spread_over_several_seconds_and_mixed_ids_are_delivered_once_in_order(): void
    {
        $seconds = ['2026-12-20 10:00:00', '2026-12-20 10:00:01', '2026-12-20 10:00:02'];
        $this->seedAuditRows($this->store, array_merge(...array_map(fn ($s) => array_fill(0, 4, $s), $seconds)));
        $this->seedAuditRows($this->store, array_fill(0, 3, '2026-12-20 10:00:01'), false);
        $expected = $this->mappedIdsInPullOrder();

        [$pages, $delivered] = $this->pageLikeTheClient(5);

        $this->assertSame(3, $pages);
        $this->assertCount(15, $delivered);
        $this->assertSame($expected, $delivered);
    }

    public function test_rows_with_no_updated_at_are_paged_by_offset_and_hand_over_to_the_cursor_once_dated_rows_arrive(): void
    {
        $blank = array_map(fn ($i) => [
            'user_id' => $this->store->user_id, 'store_id' => $this->store->id, 'action' => 'PRODUCT_UPDATED',
            'description' => "undated {$i}", 'properties' => json_encode(['client_id' => (string) Str::uuid()]),
            'created_at' => '2026-09-12 13:40:35', 'updated_at' => null,
        ], range(1, 620));
        foreach (array_chunk($blank, 200) as $chunk) {
            DB::table('activity_logs')->insert($chunk);
        }
        $this->seedAuditRows($this->store, array_fill(0, 1100, self::TIED_AT));
        $this->seedAuditRows($this->store, ['2026-12-21 08:00:00', '2026-12-21 08:00:01']);
        $expected = $this->mappedIdsInPullOrder();

        $delivered = [];
        $cursor = null;
        $offset = 0;
        for ($pages = 1; $pages <= self::PAGE_CAP; $pages++) {
            $body = ['last_synced' => [], 'page_offset' => ['audit_logs' => $offset], 'page_cursor' => $cursor ? ['audit_logs' => $cursor] : []];
            $response = $this->actingAs($this->owner)->postJson('/api/v1/app/sync/pull', $body, ['X-App-Version' => '9.9.9'])->assertOk();
            $records = $response->json('changes.audit_logs');
            foreach ($records as $record) {
                $delivered[] = (string) $record['id'];
            }
            $offset += count($records);
            if (! $response->json('has_more.audit_logs')) {
                break;
            }
            $last = end($records);
            $cursor = is_string($last['updated_at']) ? ['updated_at' => $last['updated_at'], 'id' => (string) $last['id']] : $cursor;
        }

        $this->assertLessThan(self::PAGE_CAP, $pages);
        $this->assertCount(1722, $delivered);
        $this->assertSame($expected, $delivered);
    }
}
