<?php

namespace Tests\Feature\Admin;

use App\Mail\AdminNotification;
use App\Models\ActivityLog;
use App\Models\Notification;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

/**
 * A-130 and A-495: a forced password reset's audit row and in-app
 * notification must never carry the plaintext temporary password.
 */
class AdminForcePasswordResetAuditTest extends TestCase
{
    use RefreshDatabase;

    #[Test]
    public function forcing_a_password_reset_never_stores_the_plaintext_password_in_the_log_or_notification(): void
    {
        Mail::fake();

        $superAdmin = User::create([
            'first_name' => 'Super', 'last_name' => 'Admin',
            'email' => 'super@dumosrx.com', 'password' => bcrypt('password'),
            'role' => 'super_admin',
        ]);

        $target = User::create([
            'first_name' => 'Target', 'last_name' => 'User',
            'email' => 'target@dumosrx.com', 'password' => bcrypt('password'),
            'role' => 'store_owner',
        ]);

        $this->withoutMiddleware([
            \App\Http\Middleware\CheckAccountStatus::class,
            \App\Http\Middleware\EnsureEmailIsVerified::class,
            \Illuminate\Routing\Middleware\ThrottleRequests::class,
        ]);

        $response = $this->actingAs($superAdmin)
            ->postJson("/api/v1/admin/users/{$target->id}/reset-password");

        $response->assertStatus(200);
        $tempPassword = $response->json('temp_password');
        $this->assertNotEmpty($tempPassword);

        $log = ActivityLog::where('action', 'PASSWORD_RESET_FORCE')->firstOrFail();

        $this->assertStringNotContainsString($tempPassword, $log->description);
        $this->assertStringContainsString($target->email, $log->description);

        $notification = Notification::where('user_id', $target->id)->firstOrFail();
        $this->assertSame('Security Alert', $notification->title);
        $this->assertStringNotContainsString($tempPassword, $notification->message);
        $this->assertStringContainsString('reset by an administrator', $notification->message);

        $this->assertSame(0, ActivityLog::where('description', 'like', "%{$tempPassword}%")->count());

        Mail::assertQueued(AdminNotification::class, fn (AdminNotification $mail) => $mail->hasTo($target->email)
            && str_contains($mail->messageText, $tempPassword));
    }
}
