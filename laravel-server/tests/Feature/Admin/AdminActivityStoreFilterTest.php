<?php

namespace Tests\Feature\Admin;

use App\Models\ActivityLog;
use App\Models\Store;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

class AdminActivityStoreFilterTest extends TestCase
{
    use RefreshDatabase;

    private User $owner;

    private Store $main;

    private Store $branch;

    protected function setUp(): void
    {
        parent::setUp();

        $this->withoutMiddleware([
            \App\Http\Middleware\CheckAccountStatus::class,
            \App\Http\Middleware\EnsureEmailIsVerified::class,
            \Illuminate\Routing\Middleware\ThrottleRequests::class,
        ]);
        $this->seed(\Database\Seeders\RolesAndPermissionsSeeder::class);

        $this->owner = $this->user('store_owner');
        $this->main = Store::create(['name' => 'Main', 'user_id' => $this->owner->id, 'device_id' => 'DEVICE-'.uniqid()]);
        $this->branch = Store::create(['name' => 'Branch', 'user_id' => $this->owner->id, 'device_id' => 'DEVICE-'.uniqid()]);
    }

    private function user(string $role, ?string $storeId = null): User
    {
        return User::create([
            'first_name' => ucfirst($role), 'last_name' => 'Tester',
            'email' => $role.'-'.uniqid().'@dumosrx.com',
            'password' => bcrypt('password'), 'role' => $role, 'store_id' => $storeId,
        ]);
    }

    private function log(User $actor, string $action, ?Store $store): void
    {
        ActivityLog::create(['user_id' => $actor->id, 'store_id' => $store?->id, 'action' => $action, 'description' => $action]);
    }

    private function actionsFor(User $viewer, Store $store): array
    {
        return array_column(
            $this->actingAs($viewer)->getJson('/api/v1/admin/activity-logs?store_id='.$store->id)->assertOk()->json('data'),
            'action'
        );
    }

    #[Test]
    public function an_admin_action_recorded_on_the_store_shows_under_that_store(): void
    {
        $this->log($this->user('platform_admin'), 'ADMIN_IMPERSONATION', $this->main);

        $this->assertSame(['ADMIN_IMPERSONATION'], $this->actionsFor($this->user('super_admin'), $this->main));
    }

    #[Test]
    public function an_owners_row_on_another_branch_does_not_show(): void
    {
        $this->log($this->owner, 'MAIN_ACTION', $this->main);
        $this->log($this->owner, 'BRANCH_ACTION', $this->branch);

        $this->assertSame(['MAIN_ACTION'], $this->actionsFor($this->user('super_admin'), $this->main));
    }

    #[Test]
    public function a_legacy_row_without_a_store_still_matches_by_the_actors_store(): void
    {
        $this->log($this->user('cashier', $this->main->id), 'LEGACY_STAFF_ACTION', null);
        $this->log($this->user('cashier', $this->branch->id), 'OTHER_BRANCH_LEGACY', null);

        $this->assertSame(['LEGACY_STAFF_ACTION'], $this->actionsFor($this->user('super_admin'), $this->main));
    }

    #[Test]
    public function a_super_admin_actor_on_the_store_stays_hidden_from_a_platform_admin(): void
    {
        $this->log($this->user('super_admin'), 'SUPER_ONLY_ACTION', $this->main);
        $this->log($this->user('platform_admin'), 'PEER_ACTION', $this->main);

        $this->assertSame(['PEER_ACTION'], $this->actionsFor($this->user('platform_admin'), $this->main));
    }

    #[Test]
    public function rows_sharing_one_second_page_without_repeats_or_gaps(): void
    {
        $at = now()->startOfSecond();
        foreach (range(1, 60) as $i) {
            ActivityLog::forceCreate(['user_id' => $this->owner->id, 'store_id' => $this->main->id, 'action' => "ROW_{$i}", 'description' => 'x', 'created_at' => $at, 'updated_at' => $at]);
        }
        $viewer = $this->user('super_admin');

        $ids = collect([1, 2])->flatMap(fn (int $page) => array_column(
            $this->actingAs($viewer)->getJson("/api/v1/admin/activity-logs?store_id={$this->main->id}&page={$page}")->assertOk()->json('data'), 'id'
        ));

        $this->assertSame(range(60, 1), $ids->all());
    }
}
