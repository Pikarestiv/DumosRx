<?php

namespace Tests\Feature\Admin;

use App\Mail\AdminNotification;
use App\Mail\PasswordResetEmail;
use App\Models\ActivityLog;
use App\Models\Notification;
use App\Models\Store;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

/**
 * A-130, A-495, A-497: an admin "New password" sends the reset-token link
 * and never creates, stores or transmits a password.
 */
class AdminForcePasswordResetAuditTest extends TestCase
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

    #[Test]
    public function it_emails_a_working_reset_link_and_leaves_the_old_password_in_place(): void
    {
        Mail::fake();
        [$owner] = $this->makeOwnerWithStore();

        $response = $this->forceReset($owner);

        $response->assertOk()
            ->assertJsonPath('email', 'target@dumosrx.com')
            ->assertJsonPath('temp_password', null);
        $this->assertTrue(Hash::check('old-password', $owner->fresh()->password));

        $resetUrl = null;
        Mail::assertQueued(PasswordResetEmail::class, function (PasswordResetEmail $mail) use (&$resetUrl) {
            $resetUrl = $mail->resetUrl;

            return $mail->hasTo('target@dumosrx.com');
        });
        $this->assertStringStartsWith('https://frontend.test/reset-password?token=', $resetUrl);

        parse_str((string) parse_url($resetUrl, PHP_URL_QUERY), $query);
        $this->postJson('/api/v1/reset-password', [
            'token' => $query['token'],
            'email' => $query['email'],
            'password' => 'chosen-by-owner',
            'password_confirmation' => 'chosen-by-owner',
        ])->assertOk();

        $this->assertTrue(Hash::check('chosen-by-owner', $owner->fresh()->password));
    }

    #[Test]
    public function the_audit_row_names_the_actor_target_and_store_without_the_link_token(): void
    {
        Mail::fake();
        [$owner, $store] = $this->makeOwnerWithStore();

        $this->forceReset($owner)->assertOk();

        $token = null;
        Mail::assertQueued(PasswordResetEmail::class, function (PasswordResetEmail $mail) use (&$token) {
            parse_str((string) parse_url($mail->resetUrl, PHP_URL_QUERY), $query);
            $token = $query['token'];

            return true;
        });

        $log = ActivityLog::where('action', 'PASSWORD_RESET_FORCE')->firstOrFail();
        $this->assertSame($this->superAdmin->id, $log->user_id);
        $this->assertSame($store->id, $log->store_id);
        $this->assertStringContainsString($owner->email, $log->description);
        $this->assertSame(0, ActivityLog::where('description', 'like', "%{$token}%")->count());
        $this->assertSame(0, Notification::where('message', 'like', "%{$token}%")->count());

        $notification = Notification::where('user_id', $owner->id)->firstOrFail();
        $this->assertSame('Security Alert', $notification->title);
        $this->assertStringContainsString('link', $notification->message);
        Mail::assertNotQueued(AdminNotification::class, fn (AdminNotification $mail) => str_contains($mail->messageText, 'temporary password'));
    }

    #[Test]
    public function a_staff_target_is_logged_against_their_employer_store(): void
    {
        Mail::fake();
        [, $store] = $this->makeOwnerWithStore();
        $staff = User::create([
            'first_name' => 'Staff', 'last_name' => 'Member', 'email' => 'staff@dumosrx.com',
            'password' => bcrypt('password'), 'role' => 'cashier', 'store_id' => $store->id,
        ]);

        $this->forceReset($staff)->assertOk();

        $this->assertSame($store->id, ActivityLog::where('action', 'PASSWORD_RESET_FORCE')->value('store_id'));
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
    public function the_queued_job_payloads_carry_no_password(): void
    {
        config(['queue.default' => 'database']);
        [$owner] = $this->makeOwnerWithStore();

        $this->forceReset($owner)->assertOk();

        $payloads = DB::table('jobs')->pluck('payload');
        $this->assertNotEmpty($payloads);
        $this->assertTrue($payloads->contains(fn ($p) => str_contains($p, 'PasswordResetEmail')));
        foreach ($payloads as $payload) {
            $this->assertStringNotContainsStringIgnoringCase('temporary password', $payload);
        }
        $this->assertTrue(Hash::check('old-password', $owner->fresh()->password));
    }

    #[Test]
    public function a_user_without_an_email_gets_a_422_and_nothing_changes(): void
    {
        Mail::fake();
        $phoneOnly = User::create([
            'first_name' => 'No', 'last_name' => 'Email', 'email' => null,
            'password' => bcrypt('old-password'), 'role' => 'store_owner',
        ]);

        $this->forceReset($phoneOnly)
            ->assertStatus(422)
            ->assertJsonPath('message', 'This user has no email address, so a reset link cannot be sent.')
            ->assertJsonMissingPath('temp_password');

        Mail::assertNothingQueued();
        $this->assertSame(0, ActivityLog::where('action', 'PASSWORD_RESET_FORCE')->count());
        $this->assertSame(0, DB::table('password_reset_tokens')->count());
    }

    #[Test]
    public function the_sixth_admin_reset_in_a_minute_is_rate_limited(): void
    {
        Mail::fake();
        [$owner] = $this->makeOwnerWithStore();

        for ($i = 0; $i < 5; $i++) {
            $this->forceReset($owner)->assertOk();
        }

        $this->forceReset($owner)->assertStatus(429);
    }

    #[Test]
    public function no_link_goes_out_when_the_audit_row_cannot_be_written(): void
    {
        Mail::fake();
        [$owner] = $this->makeOwnerWithStore();
        ActivityLog::creating(function (ActivityLog $log) {
            if ($log->action === 'PASSWORD_RESET_FORCE') {
                throw new \RuntimeException('audit insert failed');
            }
        });

        $this->forceReset($owner)->assertStatus(500);

        Mail::assertNotQueued(PasswordResetEmail::class);
        $this->assertSame(0, DB::table('password_reset_tokens')->count());
        $this->assertSame(0, Notification::where('user_id', $owner->id)->count());
    }

    #[Test]
    public function a_failed_link_send_leaves_no_audit_row_claiming_it_was_sent(): void
    {
        [$owner] = $this->makeOwnerWithStore();
        Mail::shouldReceive('to')->andThrow(new \RuntimeException('mail transport down'));

        $this->forceReset($owner)->assertStatus(500);

        $this->assertSame(0, ActivityLog::where('action', 'PASSWORD_RESET_FORCE')->count());
        $this->assertSame(0, DB::table('password_reset_tokens')->count());
    }

    #[Test]
    public function admin_resets_do_not_spend_the_public_login_bucket(): void
    {
        Mail::fake();
        [$owner] = $this->makeOwnerWithStore();

        for ($i = 0; $i < 5; $i++) {
            $this->forceReset($owner)->assertOk();
        }

        $login = $this->postJson('/api/v1/login', ['email' => 'nobody@dumosrx.com', 'password' => 'wrong-password']);
        $this->assertNotSame(429, $login->status());

        $this->forceReset($owner)->assertStatus(429);
    }

    #[Test]
    public function the_admin_bucket_is_per_admin_not_per_ip(): void
    {
        Mail::fake();
        [$owner] = $this->makeOwnerWithStore();
        $otherAdmin = User::create([
            'first_name' => 'Other', 'last_name' => 'Admin', 'email' => 'other@dumosrx.com',
            'password' => bcrypt('password'), 'role' => 'super_admin',
        ]);

        for ($i = 0; $i < 5; $i++) {
            $this->forceReset($owner)->assertOk();
        }

        $this->actingAs($otherAdmin)->postJson("/api/v1/admin/users/{$owner->id}/reset-password")->assertOk();
    }

    #[Test]
    public function an_admin_without_the_permission_is_forbidden(): void
    {
        Mail::fake();
        [$owner] = $this->makeOwnerWithStore();
        $agent = User::create([
            'first_name' => 'Agent', 'last_name' => 'User', 'email' => 'agent@dumosrx.com',
            'password' => bcrypt('password'), 'role' => 'agent',
        ]);

        $this->actingAs($agent)->postJson("/api/v1/admin/users/{$owner->id}/reset-password")->assertForbidden();

        Mail::assertNothingQueued();
    }
}
