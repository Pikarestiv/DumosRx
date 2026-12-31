<?php

namespace Tests\Feature\Admin;

use App\Mail\PasswordResetEmail;
use App\Models\ActivityLog;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

class AdminPlatformInviteTest extends TestCase
{
    use RefreshDatabase;

    private User $superAdmin;

    protected function setUp(): void
    {
        parent::setUp();

        $this->seed(\Database\Seeders\RolesAndPermissionsSeeder::class);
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

    private function create(array $overrides = [])
    {
        return $this->actingAs($this->superAdmin)->postJson('/api/v1/admin/users', array_merge([
            'first_name' => 'Ada', 'last_name' => 'Obi', 'email' => 'ada@dumosrx.com', 'role' => 'agent',
        ], $overrides));
    }

    #[Test]
    public function without_a_password_the_new_member_is_emailed_a_set_password_link_that_returns_to_the_admin(): void
    {
        Mail::fake();

        $this->create()->assertCreated()->assertJsonPath('invited', true);

        $user = User::where('email', 'ada@dumosrx.com')->firstOrFail();
        Mail::assertQueued(PasswordResetEmail::class, fn (PasswordResetEmail $mail) => $mail->hasTo('ada@dumosrx.com')
            && str_contains($mail->resetUrl, '/reset-password?token=')
            && str_ends_with($mail->resetUrl, '&next=admin'));
        $this->assertTrue(DB::table('password_reset_tokens')->where('email', 'ada@dumosrx.com')->exists());
        $this->assertSame(1, ActivityLog::where('action', 'PLATFORM_INVITE_SENT')->where('user_id', $this->superAdmin->id)->count());
        $this->assertSame('agent', $user->role);

        foreach (['', 'password', 'password123', 'ada@dumosrx.com'] as $guess) {
            $this->assertFalse(Hash::check($guess, $user->password));
        }
        $this->app['auth']->forgetGuards();
        $this->assertFalse($this->postJson('/api/v1/login', ['email' => 'ada@dumosrx.com', 'password' => 'password123'])->isSuccessful());
    }

    #[Test]
    public function an_old_bundle_sending_a_password_keeps_that_password_and_gets_no_invite(): void
    {
        Mail::fake();

        $this->create(['password' => 'chosen-by-admin'])->assertCreated()->assertJsonPath('invited', false);

        $this->assertTrue(Hash::check('chosen-by-admin', User::where('email', 'ada@dumosrx.com')->value('password')));
        Mail::assertNotQueued(PasswordResetEmail::class);
        $this->assertSame(0, ActivityLog::where('action', 'PLATFORM_INVITE_SENT')->count());
    }

    #[Test]
    public function a_short_password_is_still_refused(): void
    {
        $this->create(['password' => 'short'])->assertStatus(422)->assertJsonValidationErrors('password');
    }

    #[Test]
    public function a_failed_invite_email_keeps_the_account_and_reports_invited_false(): void
    {
        Mail::shouldReceive('to')->andThrow(new \RuntimeException('smtp down'));

        $this->create()->assertCreated()->assertJsonPath('invited', false);

        $this->assertTrue(User::where('email', 'ada@dumosrx.com')->exists());
        $this->assertSame(1, ActivityLog::where('action', 'PLATFORM_ACCOUNT_CREATED')->count());
        $this->assertSame(0, ActivityLog::where('action', 'PLATFORM_INVITE_SENT')->count());
    }
}
