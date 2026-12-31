<?php

namespace Tests\Feature\Admin;

use App\Models\Store;
use App\Models\StoreStatusSnapshot;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

class AdminUserListRowFieldsTest extends TestCase
{
    use RefreshDatabase;

    private User $superAdmin;

    protected function setUp(): void
    {
        parent::setUp();

        $this->seed(\Database\Seeders\RolesAndPermissionsSeeder::class);
        $this->travelTo(now()->setDate(2026, 12, 20)->setTime(12, 0));
        $this->superAdmin = $this->makeUser('super_admin', ['email' => 'super@dumosrx.com']);

        $this->withoutMiddleware([
            \App\Http\Middleware\CheckAccountStatus::class,
            \App\Http\Middleware\EnsureEmailIsVerified::class,
            \Illuminate\Routing\Middleware\ThrottleRequests::class,
        ]);
    }

    private function makeUser(string $role, array $attributes = []): User
    {
        return User::create(array_merge([
            'first_name' => 'User', 'last_name' => uniqid(), 'email' => uniqid('u').'@dumosrx.com',
            'password' => bcrypt('password'), 'role' => $role,
        ], $attributes));
    }

    private function makeStore(User $owner, string $name, array $attributes = []): Store
    {
        $store = Store::create(array_merge(['user_id' => $owner->id, 'name' => $name, 'device_id' => uniqid('DRX-')], $attributes));
        $store->forceFill(['created_at' => $attributes['created_at'] ?? now()])->save();

        return $store;
    }

    private function snapshot(Store $store, string $status, int $rank): void
    {
        StoreStatusSnapshot::updateOrCreate(['store_id' => $store->id], ['operating_status' => $status, 'sync_level' => 'agrees', 'needs_rank' => $rank, 'computed_at' => now()]);
    }

    private function list(string $query = '', ?User $as = null): array
    {
        return $this->actingAs($as ?? $this->superAdmin)->getJson("/api/v1/admin/users?{$query}")->assertOk()->json();
    }

    private function row(array $payload, string $id): array
    {
        return collect($payload['data'])->firstWhere('id', $id);
    }

    #[Test]
    public function an_owner_row_carries_whatsapp_digits_and_its_oldest_three_unarchived_stores_with_status(): void
    {
        $owner = $this->makeUser('store_owner', ['phone' => '0803 123 4567']);
        $first = $this->makeStore($owner, 'Main', ['location' => 'Enugu', 'currency' => 'NGN', 'created_at' => now()->subDays(4)]);
        $second = $this->makeStore($owner, 'Annex', ['created_at' => now()->subDays(3)]);
        $third = $this->makeStore($owner, 'Market', ['created_at' => now()->subDays(2)]);
        $this->makeStore($owner, 'Newest', ['created_at' => now()->subDay()]);
        $this->makeStore($owner, 'Closed', ['created_at' => now()->subDays(9)])->delete();
        $this->snapshot($first, 'selling', 5);
        $this->snapshot($second, 'sync_failing', 1);
        StoreStatusSnapshot::where('store_id', $third->id)->delete();

        $row = $this->row($this->list('account_type=owners'), $owner->id);

        $this->assertSame('2348031234567', $row['owner_whatsapp']);
        $this->assertSame(4, $row['store_count']);
        $this->assertSame([[$first->id, 'Main', 'Enugu'], [$second->id, 'Annex', null], [$third->id, 'Market', null]],
            array_map(fn ($store) => [$store['id'], $store['name'], $store['location']], $row['stores']));
        $this->assertSame(['selling', 5], [$row['stores'][0]['status']['key'], $row['stores'][0]['status']['needs_rank']]);
        $this->assertSame('sync_failing', $row['stores'][1]['status']['key']);
        $this->assertNull($row['stores'][2]['status']);
        $this->assertFalse($row['is_self']);
        $this->assertSame(0, $row['looks_after']);
    }

    #[Test]
    public function an_owner_without_a_phone_or_stores_gets_null_whatsapp_and_no_stores(): void
    {
        $owner = $this->makeUser('store_owner', ['phone' => null]);
        $this->makeStore($owner, 'Closed')->delete();

        $row = $this->row($this->list(), $owner->id);

        $this->assertNull($row['owner_whatsapp']);
        $this->assertSame([], $row['stores']);
        $this->assertSame(0, $row['store_count']);
    }

    #[Test]
    public function looks_after_counts_the_unarchived_live_stores_whose_effective_manager_is_the_member(): void
    {
        $agent = $this->makeUser('agent');
        $other = $this->makeUser('agent');
        $managed = $this->makeUser('store_owner', ['account_manager_id' => $agent->id]);
        $this->makeStore($managed, 'One');
        $this->makeStore($managed, 'Two');
        $this->makeStore($managed, 'Archived')->delete();
        $this->makeStore($managed, 'Demo', ['is_demo' => true]);
        $referred = $this->makeUser('store_owner', ['registered_by_id' => $agent->id]);
        $this->makeStore($referred, 'Referred');
        $reassigned = $this->makeUser('store_owner', ['registered_by_id' => $agent->id, 'account_manager_id' => $other->id]);
        $this->makeStore($reassigned, 'Moved');

        $payload = $this->list('account_type=platform');

        $this->assertSame(3, $this->row($payload, $agent->id)['looks_after']);
        $this->assertSame(1, $this->row($payload, $other->id)['looks_after']);
        $this->assertTrue($this->row($payload, $this->superAdmin->id)['is_self']);
    }

    #[Test]
    public function meta_counts_follow_the_search_and_tab_and_hide_the_platform_count_from_non_super_admins(): void
    {
        $platformAdmin = $this->makeUser('platform_admin', ['first_name' => 'Ifeanyi', 'last_login_at' => now()]);
        foreach ([null, null, now()->subDays(45), now()] as $i => $lastLogin) {
            $this->makeStore($this->makeUser('store_owner', ['first_name' => 'Ifeanyi', 'last_login_at' => $lastLogin]), "Shop {$i}");
        }
        $this->makeStore($this->makeUser('store_owner', ['first_name' => 'Chidi', 'last_login_at' => null]), 'Other');

        $counts = $this->list('account_type=owners&signed_in=never&search=Ifeanyi')['meta']['counts'];
        $this->assertSame(['owners' => 4, 'platform' => 1, 'everyone' => 4, 'never' => 2, 'stale_30d' => 1], $counts);

        $asPlatformAdmin = $this->list('account_type=owners&search=Ifeanyi', $platformAdmin)['meta']['counts'];
        $this->assertNull($asPlatformAdmin['platform']);
        $this->assertSame(4, $asPlatformAdmin['owners']);
    }

    #[Test]
    public function the_export_page_carries_the_new_row_fields_but_no_counts(): void
    {
        $owner = $this->makeUser('store_owner');
        $this->makeStore($owner, 'Main');

        $payload = $this->actingAs($this->superAdmin)->getJson('/api/v1/admin/users/export?account_type=owners')->assertOk()->json();

        $this->assertSame('Main', $payload['rows'][0]['stores'][0]['name']);
        $this->assertArrayNotHasKey('counts', $payload['meta']);
    }

    #[Test]
    public function a_fifty_row_page_costs_the_same_queries_as_a_five_row_page(): void
    {
        $agent = $this->makeUser('agent');
        $seed = function (int $count) use ($agent) {
            foreach (range(1, $count) as $i) {
                $owner = $this->makeUser('store_owner', ['phone' => '0803000000'.$i, 'account_manager_id' => $agent->id]);
                $this->snapshot($this->makeStore($owner, "Shop {$i}"), 'selling', 5);
                $this->makeStore($owner, "Branch {$i}");
            }
        };

        $seed(5);
        $this->countQueries();
        $small = $this->countQueries();
        $seed(45);
        $large = $this->countQueries();

        $this->assertSame($small, $large);
    }

    private function countQueries(): int
    {
        DB::flushQueryLog();
        DB::enableQueryLog();
        $this->list('per_page=50');
        $count = count(DB::getQueryLog());
        DB::disableQueryLog();

        return $count;
    }
}
