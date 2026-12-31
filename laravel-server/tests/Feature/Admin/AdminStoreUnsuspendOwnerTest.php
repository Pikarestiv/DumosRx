<?php

namespace Tests\Feature\Admin;

use App\Models\ActivityLog;
use App\Models\Store;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

class AdminStoreUnsuspendOwnerTest extends TestCase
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
            'password' => bcrypt('password'), 'role' => 'store_owner', 'is_active' => true,
        ]);
        $this->store = Store::create([
            'user_id' => $this->owner->id, 'name' => 'Test Pharmacy', 'device_id' => 'TEST-1', 'status' => 'Active',
        ]);

        $this->withoutMiddleware([
            \App\Http\Middleware\CheckAccountStatus::class,
            \App\Http\Middleware\EnsureEmailIsVerified::class,
            \Illuminate\Routing\Middleware\ThrottleRequests::class,
        ]);
    }

    private function adminPost(string $path): void
    {
        $this->actingAs($this->superAdmin)->postJson("/api/v1/admin/{$path}")->assertOk();
    }

    #[Test]
    public function unsuspending_reactivates_an_owner_the_suspension_itself_deactivated(): void
    {
        $this->adminPost("stores/{$this->store->id}/suspend");
        $this->assertFalse($this->owner->fresh()->is_active);

        $this->adminPost("stores/{$this->store->id}/unsuspend");

        $this->assertSame('Active', $this->store->fresh()->status);
        $this->assertTrue($this->owner->fresh()->is_active);
    }

    #[Test]
    public function unsuspending_leaves_an_owner_who_was_already_deactivated_before_the_suspension_inactive(): void
    {
        $this->adminPost("users/{$this->owner->id}/deactivate");
        $this->adminPost("stores/{$this->store->id}/suspend");

        $this->adminPost("stores/{$this->store->id}/unsuspend");

        $this->assertSame('Active', $this->store->fresh()->status);
        $this->assertFalse($this->owner->fresh()->is_active);
    }

    #[Test]
    public function unsuspending_leaves_an_owner_deactivated_separately_during_the_suspension_inactive(): void
    {
        $this->adminPost("stores/{$this->store->id}/suspend");
        $this->adminPost("users/{$this->owner->id}/reactivate");
        $this->adminPost("users/{$this->owner->id}/deactivate");

        $this->adminPost("stores/{$this->store->id}/unsuspend");

        $this->assertFalse($this->owner->fresh()->is_active);
    }

    #[Test]
    public function the_suspension_row_belongs_to_the_store_and_records_whether_it_deactivated_the_owner(): void
    {
        $this->adminPost("stores/{$this->store->id}/suspend");

        $log = ActivityLog::where('action', 'ACCOUNT_SUSPENSION')->sole();
        $this->assertSame($this->store->id, $log->store_id);
        $this->assertSame($this->superAdmin->id, $log->user_id);
        $this->assertTrue($log->properties['owner_deactivated']);
    }

    #[Test]
    public function suspending_an_already_suspended_store_again_still_restores_the_owner_on_unsuspend(): void
    {
        $this->adminPost("stores/{$this->store->id}/suspend");
        $this->adminPost("stores/{$this->store->id}/suspend");

        $this->adminPost("stores/{$this->store->id}/unsuspend");

        $this->assertTrue($this->owner->fresh()->is_active);
    }
}
