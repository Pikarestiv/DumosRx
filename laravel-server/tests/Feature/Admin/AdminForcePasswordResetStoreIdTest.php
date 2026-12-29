<?php

namespace Tests\Feature\Admin;

use App\Mail\PasswordResetEmail;
use App\Models\ActivityLog;
use App\Models\Notification;
use App\Models\Store;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

class AdminForcePasswordResetStoreIdTest extends TestCase
{
    use RefreshDatabase;

    private User $superAdmin;

    protected function setUp(): void
    {
        parent::setUp();

        config(['app.frontend_url' => 'https://frontend.test']);

        $this->superAdmin = User::create([
            'first_name' => 'Super', 'last_name' => 'Admin',
            'email' => 'super@dumosrx.com', 'password' => bcrypt('password'),
            'role' => 'super_admin',
        ]);

        $this->withoutMiddleware([
            \App\Http\Middleware\CheckAccountStatus::class,
            \App\Http\Middleware\EnsureEmailIsVerified::class,
        ]);
    }

    private function makeOwnerWithStore(): array
    {
        $owner = User::create([
            'first_name' => 'Target', 'last_name' => 'Owner',
            'email' => 'target@dumosrx.com', 'password' => bcrypt('old-password'),
            'role' => 'store_owner',
        ]);
        $store = Store::create(['user_id' => $owner->id, 'name' => 'Target Pharmacy', 'device_id' => 'TEST-'.uniqid()]);

        return [$owner, $store];
    }

    private function forceReset(User $target)
    {
        return $this->actingAs($this->superAdmin)->postJson("/api/v1/admin/users/{$target->id}/reset-password");
    }

    private function makeSecondStore(User $owner): Store
    {
        $this->travel(1)->minutes();

        return Store::create(['user_id' => $owner->id, 'name' => 'Target Branch', 'device_id' => 'TEST-'.uniqid()]);
    }

    #[Test]
    public function a_store_id_of_one_of_the_owners_stores_logs_the_reset_on_that_store(): void
    {
        Mail::fake();
        [$owner, $first] = $this->makeOwnerWithStore();
        $branch = $this->makeSecondStore($owner);

        $this->actingAs($this->superAdmin)
            ->postJson("/api/v1/admin/users/{$owner->id}/reset-password", ['store_id' => $branch->id])
            ->assertOk();

        $log = ActivityLog::where('action', 'PASSWORD_RESET_FORCE')->sole();
        $this->assertSame($branch->id, $log->store_id);
        $this->assertNotSame($first->id, $log->store_id);
        $this->assertSame($this->superAdmin->id, $log->user_id);
        $this->assertStringContainsString($owner->email, $log->description);
        Mail::assertQueued(PasswordResetEmail::class, fn (PasswordResetEmail $mail) => $mail->hasTo($owner->email));
    }

    #[Test]
    public function a_store_id_outside_the_targets_stores_is_refused_and_nothing_is_sent(): void
    {
        Mail::fake();
        [$owner] = $this->makeOwnerWithStore();
        $stranger = User::create([
            'first_name' => 'Other', 'last_name' => 'Owner', 'email' => 'other-owner@dumosrx.com',
            'password' => bcrypt('password'), 'role' => 'store_owner',
        ]);
        $foreign = Store::create(['user_id' => $stranger->id, 'name' => 'Other Pharmacy', 'device_id' => 'TEST-'.uniqid()]);

        $this->actingAs($this->superAdmin)
            ->postJson("/api/v1/admin/users/{$owner->id}/reset-password", ['store_id' => $foreign->id])
            ->assertStatus(422)
            ->assertJsonValidationErrors('store_id');

        Mail::assertNothingQueued();
        $this->assertSame(0, ActivityLog::where('action', 'PASSWORD_RESET_FORCE')->count());
        $this->assertSame(0, DB::table('password_reset_tokens')->count());
        $this->assertSame(0, Notification::where('user_id', $owner->id)->count());
    }

    #[Test]
    public function a_non_string_store_id_is_refused(): void
    {
        Mail::fake();
        [$owner, $store] = $this->makeOwnerWithStore();

        $this->actingAs($this->superAdmin)
            ->postJson("/api/v1/admin/users/{$owner->id}/reset-password", ['store_id' => [$store->id]])
            ->assertStatus(422)
            ->assertJsonValidationErrors('store_id');

        Mail::assertNothingQueued();
    }

    #[Test]
    public function without_a_store_id_a_multi_store_owner_is_still_logged_on_their_oldest_store(): void
    {
        Mail::fake();
        [$owner, $first] = $this->makeOwnerWithStore();
        $this->makeSecondStore($owner);

        $this->forceReset($owner)->assertOk();

        $this->assertSame($first->id, ActivityLog::where('action', 'PASSWORD_RESET_FORCE')->sole()->store_id);
    }

    #[Test]
    public function a_staff_target_accepts_their_employer_store_as_store_id(): void
    {
        Mail::fake();
        [, $store] = $this->makeOwnerWithStore();
        $staff = User::create([
            'first_name' => 'Staff', 'last_name' => 'Member', 'email' => 'staff@dumosrx.com',
            'password' => bcrypt('password'), 'role' => 'cashier', 'store_id' => $store->id,
        ]);

        $this->actingAs($this->superAdmin)
            ->postJson("/api/v1/admin/users/{$staff->id}/reset-password", ['store_id' => $store->id])
            ->assertOk();

        $this->assertSame($store->id, ActivityLog::where('action', 'PASSWORD_RESET_FORCE')->sole()->store_id);
    }

    #[Test]
    public function an_archived_store_of_the_owner_is_accepted_from_its_store_page(): void
    {
        Mail::fake();
        [$owner] = $this->makeOwnerWithStore();
        $archived = $this->makeSecondStore($owner);
        $archived->delete();

        $this->actingAs($this->superAdmin)
            ->postJson("/api/v1/admin/users/{$owner->id}/reset-password", ['store_id' => $archived->id])
            ->assertOk();

        $this->assertSame($archived->id, ActivityLog::where('action', 'PASSWORD_RESET_FORCE')->sole()->store_id);
    }
}
