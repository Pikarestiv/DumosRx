<?php

namespace Tests\Feature\Admin;

use App\Models\Store;
use App\Models\StoreStatusSnapshot;
use App\Models\SystemConfig;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Once;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

class AdminStoreListTabsTest extends TestCase
{
    use RefreshDatabase;

    private User $superAdmin;

    protected function setUp(): void
    {
        parent::setUp();
        Carbon::setTestNow(Carbon::parse('2026-12-24 12:00:00', 'UTC'));
        $this->seed(\Database\Seeders\RolesAndPermissionsSeeder::class);
        $this->superAdmin = $this->user('super_admin');
        $this->withoutMiddleware([
            \App\Http\Middleware\CheckAccountStatus::class,
            \App\Http\Middleware\EnsureEmailIsVerified::class,
            \Illuminate\Routing\Middleware\ThrottleRequests::class,
        ]);
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    private function user(string $role, array $attributes = []): User
    {
        return User::create(array_merge([
            'first_name' => 'Ada', 'last_name' => 'Okafor', 'email' => $role.'-'.uniqid().'@dumosrx.com',
            'password' => bcrypt('password'), 'role' => $role,
        ], $attributes));
    }

    private function store(string $name, ?array $snapshot = [], array $attributes = [], ?User $owner = null): Store
    {
        $store = Store::create(array_merge([
            'user_id' => ($owner ?? $this->user('store_owner'))->id, 'name' => $name,
            'device_id' => 'DRX-'.uniqid(), 'currency' => 'NGN',
        ], $attributes));
        StoreStatusSnapshot::whereKey($store->id)->delete();

        if ($snapshot !== null) {
            StoreStatusSnapshot::create(array_merge([
                'store_id' => $store->id, 'operating_status' => 'selling', 'sync_level' => 'agrees', 'needs_rank' => 4,
                'sales_30d_count' => 1, 'sales_30d_amount' => 1000, 'products_count' => 1, 'stock_at_cost' => 500,
                'plan_name' => 'pro', 'plan_state' => 'active', 'computed_at' => now()->subMinutes(3),
            ], $snapshot));
        }

        return $store;
    }

    private function list(array $query = [], ?User $as = null)
    {
        return $this->actingAs($as ?? $this->superAdmin)->getJson('/api/v1/admin/stores?'.http_build_query($query))->assertOk();
    }

    /** @return list<string> */
    private function names(array $query): array
    {
        $names = array_column($this->list($query)->json('data'), 'name');
        sort($names);

        return $names;
    }

    private function fleet(): void
    {
        $this->store('Selling');
        $this->store('Needs you', ['needs_rank' => 2, 'operating_status' => 'quiet']);
        $this->store('On trial', ['plan_state' => 'trialing']);
        $this->store('Never refreshed', null);
        $this->store('Test store', ['needs_rank' => 4, 'plan_state' => 'trialing'], ['is_demo' => true]);
        $this->store('Archived', ['needs_rank' => 2])->delete();
        $this->store('Archived test', [], ['is_demo' => true])->delete();
    }

    #[Test]
    public function each_tab_holds_only_its_own_stores(): void
    {
        $this->fleet();

        $this->assertSame(['Needs you', 'Never refreshed', 'On trial', 'Selling'], $this->names(['tab' => 'all']));
        $this->assertSame(['Needs you'], $this->names(['tab' => 'need_you']));
        $this->assertSame(['On trial'], $this->names(['tab' => 'trial']));
        $this->assertSame(['Test store'], $this->names(['tab' => 'test']));
        $this->assertSame(['Archived', 'Archived test'], $this->names(['tab' => 'archived']));
        $this->assertSame(['Archived', 'Archived test'], $this->names(['tab' => 'archived', 'archived' => 'active', 'demo' => 'exclude']));
    }

    #[Test]
    public function without_a_tab_the_old_archived_and_demo_filters_are_unchanged(): void
    {
        $this->fleet();

        $this->assertSame(['Needs you', 'Never refreshed', 'On trial', 'Selling', 'Test store'], $this->names([]));
        $this->assertSame(['Archived', 'Archived test'], $this->names(['archived' => 'only']));
        $this->assertSame(['Archived test', 'Test store'], $this->names(['archived' => 'all', 'demo' => 'only']));
    }

    #[Test]
    public function tab_counts_ignore_the_tab_but_follow_the_search_and_dropdowns(): void
    {
        $this->fleet();
        $this->store('Needs you too', ['needs_rank' => 3, 'operating_status' => 'setting_up', 'plan_name' => 'starter']);

        $this->assertSame(['all' => 5, 'need_you' => 2, 'trial' => 1, 'test' => 1, 'archived' => 2], $this->list(['tab' => 'test'])->json('meta.tab_counts'));
        $this->assertSame(['all' => 2, 'need_you' => 2, 'trial' => 0, 'test' => 0, 'archived' => 0], $this->list(['tab' => 'all', 'search' => 'Needs'])->json('meta.tab_counts'));
        $this->assertSame(['all' => 1, 'need_you' => 1, 'trial' => 0, 'test' => 0, 'archived' => 0], $this->list(['plan' => 'starter'])->json('meta.tab_counts'));
    }

    #[Test]
    public function totals_are_per_currency_follow_the_filters_and_leave_out_test_and_archived_stores(): void
    {
        $this->store('Lagos A', ['sales_30d_amount' => 120000.50, 'stock_at_cost' => 300000]);
        $this->store('Lagos B', ['sales_30d_amount' => 80000, 'stock_at_cost' => 100000, 'needs_rank' => 2]);
        $this->store('Douala', ['sales_30d_amount' => 50000, 'stock_at_cost' => 70000], ['currency' => 'XAF']);
        $this->store('Lagos not refreshed', null);
        $this->store('Lagos test', ['sales_30d_amount' => 999999, 'stock_at_cost' => 999999], ['is_demo' => true]);
        $this->store('Lagos archived', ['sales_30d_amount' => 999999, 'stock_at_cost' => 999999])->delete();

        $this->assertSame(
            ['store_count' => 4, 'sales_30d_by_currency' => ['NGN' => 200000.5, 'XAF' => 50000], 'stock_at_cost_by_currency' => ['NGN' => 400000, 'XAF' => 70000]],
            $this->list(['tab' => 'all'])->json('meta.totals'),
        );
        $this->assertSame(
            ['store_count' => 1, 'sales_30d_by_currency' => ['NGN' => 80000], 'stock_at_cost_by_currency' => ['NGN' => 100000]],
            $this->list(['tab' => 'need_you'])->json('meta.totals'),
        );
        $this->assertSame(
            ['store_count' => 3, 'sales_30d_by_currency' => ['NGN' => 200000.5], 'stock_at_cost_by_currency' => ['NGN' => 400000]],
            $this->list(['search' => 'Lagos'])->json('meta.totals'),
        );
        $this->assertSame(
            ['store_count' => 0, 'sales_30d_by_currency' => [], 'stock_at_cost_by_currency' => []],
            $this->list(['tab' => 'test'])->json('meta.totals'),
        );
        $this->assertSame(['XAF' => 50000], $this->list(['search' => 'Douala', 'tab' => 'all'])->json('meta.totals.sales_30d_by_currency'));
    }

    #[Test]
    public function totals_and_money_are_never_sent_to_an_admin_without_super_admin(): void
    {
        $this->store('Lagos A');
        $response = $this->list(['tab' => 'all'], $this->user('platform_admin'));

        $this->assertArrayNotHasKey('totals', $response->json('meta'));
        $this->assertSame(1, $response->json('meta.tab_counts.all'));
    }

    #[Test]
    public function the_owner_count_is_distinct_owners_in_the_filtered_set(): void
    {
        $chain = $this->user('store_owner');
        $this->store('Chain One', [], [], $chain);
        $this->store('Chain Two', [], [], $chain);
        $this->store('Chain Test', [], ['is_demo' => true], $chain);
        $this->store('Solo');

        $this->assertSame(2, $this->list(['tab' => 'all'])->json('meta.owner_count'));
        $this->assertSame(1, $this->list(['tab' => 'all', 'search' => 'Chain'])->json('meta.owner_count'));
    }

    #[Test]
    public function the_manager_filter_follows_the_explicit_then_referrer_then_default_manager(): void
    {
        $agent = $this->user('agent');
        $referrer = $this->user('agent');
        $default = $this->user('platform_admin');
        $leaver = $this->user('agent');
        SystemConfig::setVal('default_account_manager_id', $default->id);

        $this->store('Explicit', [], [], $this->user('store_owner', ['account_manager_id' => $agent->id, 'registered_by_id' => $referrer->id]));
        $this->store('Referred', [], [], $this->user('store_owner', ['registered_by_id' => $referrer->id]));
        $this->store('Default', [], [], $this->user('store_owner'));
        $this->store('Manager left', [], [], $this->user('store_owner', ['account_manager_id' => $leaver->id, 'registered_by_id' => $referrer->id]));
        $leaver->delete();

        $this->assertSame(['Explicit'], $this->names(['manager' => $agent->id]));
        $this->assertSame(['Manager left', 'Referred'], $this->names(['manager' => $referrer->id]));
        $this->assertSame(['Default'], $this->names(['manager' => $default->id]));
        $this->assertSame([], $this->names(['manager' => 'none']));

        SystemConfig::setVal('default_account_manager_id', null);
        $this->assertSame(['Default'], $this->names(['manager' => 'none']));
    }

    #[Test]
    public function the_operating_status_filter_reads_the_snapshot_and_keeps_suspended_stores_apart(): void
    {
        $this->store('Quiet', ['operating_status' => 'quiet']);
        $this->store('Quiet but suspended', ['operating_status' => 'quiet', 'needs_rank' => 4], ['status' => 'Suspended']);
        $this->store('Selling');

        $this->assertSame(['Quiet'], $this->names(['operating_status' => 'quiet']));
        $this->assertSame(['Quiet but suspended'], $this->names(['operating_status' => 'suspended']));
        $this->assertSame(['Quiet', 'Quiet but suspended', 'Selling'], $this->names(['operating_status' => 'not-a-status']));
        $this->assertSame(
            ['sync_failing' => 0, 'offline' => 0, 'setting_up' => 0, 'quiet' => 1, 'selling' => 1, 'unknown' => 0, 'need_you' => 0, 'suspended' => 1],
            $this->list(['operating_status' => 'quiet'])->json('meta.status_counts'),
        );
    }

    #[Test]
    public function the_plan_filter_reads_the_snapshot_plan_so_it_agrees_with_the_cell(): void
    {
        $this->store('Pro in grace', ['plan_name' => 'pro', 'plan_state' => 'in_grace']);
        $this->store('Starter', ['plan_name' => 'starter']);
        $this->store('Free', ['plan_name' => 'free', 'plan_state' => 'lapsed']);

        $this->assertSame(['Pro in grace'], $this->names(['plan' => 'pro']));
        $this->assertSame(['Free'], $this->names(['plan' => 'free']));
    }

    #[Test]
    public function every_new_filter_still_answers_before_the_snapshot_migrations_have_run(): void
    {
        $this->store('Beta', null);
        $this->store('Alpha', null, ['status' => 'Suspended']);
        Schema::drop('store_status_snapshots');
        Once::flush();

        foreach (['need_you', 'trial', 'all', 'test', 'archived'] as $tab) {
            $this->list(['tab' => $tab, 'operating_status' => 'quiet', 'plan' => 'pro', 'manager' => 'none']);
        }
        $response = $this->list(['tab' => 'all']);

        $this->assertSame(['all' => 2, 'need_you' => 0, 'trial' => 0, 'test' => 0, 'archived' => 0], $response->json('meta.tab_counts'));
        $this->assertSame(['store_count' => 2, 'sales_30d_by_currency' => [], 'stock_at_cost_by_currency' => []], $response->json('meta.totals'));
        $this->assertSame(['Alpha'], $this->names(['operating_status' => 'suspended']));
    }

    #[Test]
    public function list_pages_hold_ten_rows_and_never_repeat_a_store(): void
    {
        foreach (range(1, 12) as $i) {
            $this->store('Tied '.$i);
        }

        $first = array_column($this->list(['tab' => 'all', 'sort' => 'needs_you', 'page' => 1])->json('data'), 'id');
        $second = array_column($this->list(['tab' => 'all', 'sort' => 'needs_you', 'page' => 2])->json('data'), 'id');

        $this->assertSame([10, 2], [count($first), count($second)]);
        $this->assertSame([], array_intersect($first, $second));
        $this->assertSame(Store::orderBy('id')->pluck('id')->all(), array_merge($first, $second));
    }

    #[Test]
    public function an_export_page_holds_fifty_rows_and_carries_only_pagination(): void
    {
        foreach (range(1, 51) as $i) {
            $this->store('Bulk '.$i);
        }

        $first = $this->actingAs($this->superAdmin)->getJson('/api/v1/admin/stores/export?tab=all&page=1')->assertOk()->json();
        $second = $this->actingAs($this->superAdmin)->getJson('/api/v1/admin/stores/export?tab=all&page=2')->assertOk()->json();

        $this->assertSame([50, 1, 2, 51], [count($first['rows']), count($second['rows']), $first['meta']['last_page'], $first['meta']['total']]);
        $this->assertArrayNotHasKey('tab_counts', $first['meta']);
    }

    #[Test]
    public function a_suspended_store_with_an_old_urgent_snapshot_is_never_in_the_needs_you_tab(): void
    {
        $this->store('Suspended last week', ['needs_rank' => 2, 'operating_status' => 'quiet'], ['status' => 'Suspended']);
        $this->store('Quiet', ['needs_rank' => 2, 'operating_status' => 'quiet']);

        $response = $this->list(['tab' => 'need_you']);

        $this->assertSame(['Quiet'], array_column($response->json('data'), 'name'));
        $this->assertSame([1, 1], [$response->json('meta.tab_counts.need_you'), $response->json('meta.status_counts.need_you')]);
    }

    #[Test]
    public function before_the_list_columns_migration_the_plan_filter_uses_the_old_query_and_trial_and_totals_are_empty(): void
    {
        $owner = $this->user('store_owner');
        \App\Models\Subscription::create([
            'user_id' => $owner->id, 'plan_name' => 'pro', 'license_key' => 'LIC-'.uniqid(), 'status' => 'active',
            'is_trial' => true, 'start_date' => now()->subDay(), 'end_date' => now()->addDays(5),
        ]);
        $this->store('Pro trial', [], [], $owner);
        $this->store('No plan', []);
        Schema::table('store_status_snapshots', fn (\Illuminate\Database\Schema\Blueprint $table) => $table->dropColumn([
            'sales_30d_amount', 'products_count', 'stock_at_cost', 'plan_name', 'plan_state', 'plan_ends_at', 'plan_is_trial',
        ]));
        Once::flush();

        $this->assertSame(['Pro trial'], $this->names(['plan' => 'pro']));
        $this->assertSame([], $this->names(['tab' => 'trial']));
        $this->assertSame(['store_count' => 2, 'sales_30d_by_currency' => [], 'stock_at_cost_by_currency' => []], $this->list(['tab' => 'all'])->json('meta.totals'));
    }
}
