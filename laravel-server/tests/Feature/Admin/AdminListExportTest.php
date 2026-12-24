<?php

namespace Tests\Feature\Admin;

use App\Models\ActivityLog;
use App\Models\Store;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

class AdminListExportTest extends TestCase
{
    use RefreshDatabase;

    protected User $superAdmin;

    protected function setUp(): void
    {
        parent::setUp();

        $this->superAdmin = User::create([
            'first_name' => 'Super', 'last_name' => 'Admin', 'email' => 'super@dumosrx.com',
            'password' => bcrypt('password'), 'role' => 'super_admin',
        ]);

        $this->withoutMiddleware([
            \App\Http\Middleware\CheckAccountStatus::class,
            \App\Http\Middleware\EnsureEmailIsVerified::class,
            \Illuminate\Routing\Middleware\ThrottleRequests::class,
        ]);
    }

    private function seedStores(int $count, string $prefix, string $status = 'Active'): void
    {
        for ($i = 1; $i <= $count; $i++) {
            $owner = User::create([
                'first_name' => $prefix, 'last_name' => "Owner {$i}", 'email' => strtolower($prefix)."-{$i}@dumosrx.com",
                'password' => bcrypt('password'), 'role' => 'store_owner',
            ]);
            Store::create(['user_id' => $owner->id, 'name' => "{$prefix} Store {$i}", 'device_id' => "{$prefix}-{$i}", 'status' => $status]);
        }
    }

    #[Test]
    public function store_export_pages_cover_every_row_matching_the_filters_fifty_at_a_time(): void
    {
        $this->seedStores(53, 'Kano');
        $this->seedStores(4, 'KanoS', 'Suspended');
        $this->seedStores(3, 'Enugu');

        $first = $this->actingAs($this->superAdmin)->getJson('/api/v1/admin/stores/export?search=Kano&status=Active&page=1')->assertOk();
        $second = $this->getJson('/api/v1/admin/stores/export?search=Kano&status=Active&page=2')->assertOk();

        $this->assertCount(50, $first->json('rows'));
        $this->assertSame(53, $first->json('meta.total'));
        $this->assertSame(2, $first->json('meta.last_page'));
        $names = collect([...$first->json('rows'), ...$second->json('rows')])->pluck('name');
        $this->assertCount(53, $names->unique());
        $this->assertTrue($names->every(fn ($name) => str_starts_with($name, 'Kano Store')));
        $this->assertSame(10, count($this->getJson('/api/v1/admin/stores?search=Kano&status=Active')->json('data')));
    }

    #[Test]
    public function the_first_export_page_is_audited_once_with_the_filters_and_total(): void
    {
        $this->seedStores(3, 'Kano');

        $this->actingAs($this->superAdmin)->getJson('/api/v1/admin/stores/export?search=Kano&junk=x&page=1&tab=all')->assertOk();
        $this->getJson('/api/v1/admin/stores/export?search=Kano&page=2')->assertOk();

        $log = ActivityLog::where('action', 'ADMIN_LIST_EXPORT')->sole();
        $this->assertSame($this->superAdmin->id, $log->user_id);
        $this->assertSame('stores', $log->properties['list']);
        $this->assertEquals(['archived' => null, 'demo' => null, 'plan' => null, 'search_used' => true, 'status' => null, 'sort' => null, 'direction' => null, 'tab' => 'all', 'operating_status' => null, 'manager' => null], $log->properties['filters']);
        $this->assertStringNotContainsString('Kano', json_encode($log->properties));
        $this->assertSame(3, $log->properties['total']);
    }

    #[Test]
    public function user_export_respects_the_account_type_filter_and_pages_fifty_at_a_time(): void
    {
        $this->seedStores(52, 'Kano');

        $first = $this->actingAs($this->superAdmin)->getJson('/api/v1/admin/users/export?account_type=owners&page=1')->assertOk();
        $second = $this->getJson('/api/v1/admin/users/export?account_type=owners&page=2')->assertOk();

        $this->assertCount(50, $first->json('rows'));
        $this->assertSame(52, $first->json('meta.total'));
        $emails = collect([...$first->json('rows'), ...$second->json('rows')])->pluck('email');
        $this->assertCount(52, $emails->unique());
        $this->assertNotContains('super@dumosrx.com', $emails);
        $this->assertSame('users', ActivityLog::where('action', 'ADMIN_LIST_EXPORT')->sole()->properties['list']);
    }

    #[Test]
    public function only_a_super_admin_can_export_either_list(): void
    {
        $partner = User::create([
            'first_name' => 'Partner', 'last_name' => 'Admin', 'email' => 'partner@dumosrx.com',
            'password' => bcrypt('password'), 'role' => 'platform_admin',
        ]);

        $this->actingAs($partner)->getJson('/api/v1/admin/stores/export')->assertForbidden();
        $this->actingAs($partner)->getJson('/api/v1/admin/users/export')->assertForbidden();
        $this->assertSame(0, ActivityLog::where('action', 'ADMIN_LIST_EXPORT')->count());
    }

    #[Test]
    public function an_unknown_account_type_is_refused(): void
    {
        $this->actingAs($this->superAdmin)->getJson('/api/v1/admin/users/export?account_type=everyone')->assertStatus(422);
    }

    #[Test]
    public function rows_sharing_a_created_at_second_page_in_a_stable_id_order_for_both_lists(): void
    {
        $this->seedStores(55, 'Tie');
        $tiedAt = now()->subDay()->startOfSecond();
        Store::query()->update(['created_at' => $tiedAt]);
        User::where('role', 'store_owner')->update(['created_at' => $tiedAt]);

        foreach (['stores' => Store::orderBy('id')->pluck('id'), 'users' => User::where('role', 'store_owner')->orderBy('id')->pluck('id')] as $list => $expected) {
            $query = $list === 'users' ? 'account_type=owners&' : '';
            $ids = collect([1, 2])->flatMap(fn ($page) => $this->actingAs($this->superAdmin)
                ->getJson("/api/v1/admin/{$list}/export?{$query}page={$page}")->assertOk()->json('rows'))->pluck('id');

            $this->assertSame($expected->all(), $ids->all(), $list);
        }
    }

    #[Test]
    public function each_admin_has_their_own_export_rate_limit_on_both_routes(): void
    {
        $this->app->forgetInstance(\Illuminate\Routing\Middleware\ThrottleRequests::class);
        $other = User::create([
            'first_name' => 'Other', 'last_name' => 'Admin', 'email' => 'other@dumosrx.com',
            'password' => bcrypt('password'), 'role' => 'super_admin',
        ]);

        for ($i = 0; $i < 40; $i++) {
            $this->actingAs($this->superAdmin)->getJson('/api/v1/admin/'.($i % 2 ? 'users' : 'stores').'/export')->assertOk();
        }

        $this->actingAs($this->superAdmin)->getJson('/api/v1/admin/stores/export')->assertStatus(429);
        $this->actingAs($this->superAdmin)->getJson('/api/v1/admin/users/export')->assertStatus(429);
        $this->actingAs($this->superAdmin)->getJson('/api/v1/admin/stores')->assertOk();
        $this->actingAs($other)->getJson('/api/v1/admin/stores/export')->assertOk();
    }
}
