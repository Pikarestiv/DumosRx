<?php

namespace Tests\Feature\Admin;

use App\Models\ActivityLog;
use App\Models\Store;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

class AdminImpersonationAuditTest extends TestCase
{
    use RefreshDatabase;

    protected User $superAdmin;

    protected User $owner;

    protected Store $store;

    protected function setUp(): void
    {
        parent::setUp();

        $this->superAdmin = User::create([
            'first_name' => 'Super', 'last_name' => 'Admin', 'email' => 'super@dumosrx.com',
            'password' => bcrypt('password'), 'role' => 'super_admin',
        ]);
        $this->owner = User::create([
            'first_name' => 'Store', 'last_name' => 'Owner', 'email' => 'owner@dumosrx.com',
            'password' => bcrypt('password'), 'role' => 'store_owner',
        ]);
        $this->store = Store::create(['user_id' => $this->owner->id, 'name' => 'Test Pharmacy', 'device_id' => 'TEST-1']);

        $this->withoutMiddleware([
            \App\Http\Middleware\CheckAccountStatus::class,
            \App\Http\Middleware\EnsureEmailIsVerified::class,
            \Illuminate\Routing\Middleware\ThrottleRequests::class,
        ]);
    }

    #[Test]
    public function using_a_store_is_logged_against_that_store_with_the_admin_as_actor_and_shows_in_its_activity(): void
    {
        $this->actingAs($this->superAdmin)->postJson("/api/v1/admin/stores/{$this->store->id}/impersonate")->assertOk();

        $log = ActivityLog::where('action', 'ADMIN_IMPERSONATION')->sole();
        $this->assertSame($this->store->id, $log->store_id);
        $this->assertSame($this->superAdmin->id, $log->user_id);
        $this->assertSame($this->owner->id, $log->properties['owner_id']);

        $activity = collect($this->getJson("/api/v1/admin/stores/{$this->store->id}")->assertOk()->json('recent_activity'))
            ->firstWhere('action', 'ADMIN_IMPERSONATION');
        $this->assertSame('Super Admin', $activity['actor']);
    }

    #[Test]
    public function ending_the_session_is_logged_against_the_store_that_was_being_used(): void
    {
        $this->actingAs($this->superAdmin)->postJson("/api/v1/admin/stores/{$this->store->id}/impersonate")->assertOk();
        $token = $this->superAdmin->createToken('admin-web')->plainTextToken;

        $this->postJson('/api/v1/admin/restore-session', ['token' => $token])->assertOk();

        $end = ActivityLog::where('action', 'ADMIN_IMPERSONATION_END')->sole();
        $this->assertSame($this->store->id, $end->store_id);
        $this->assertSame($this->superAdmin->id, $end->user_id);
    }

    #[Test]
    public function ending_a_session_with_no_recorded_impersonation_logs_without_a_store(): void
    {
        $token = $this->superAdmin->createToken('admin-web')->plainTextToken;

        $this->actingAs($this->superAdmin)->postJson('/api/v1/admin/restore-session', ['token' => $token])->assertOk();

        $this->assertNull(ActivityLog::where('action', 'ADMIN_IMPERSONATION_END')->sole()->store_id);
    }
}
