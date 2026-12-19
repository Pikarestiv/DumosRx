<?php

namespace Tests\Feature;

use App\Mail\SuperAdminAlertMail;
use App\Models\SystemConfig;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

class RegistrationRoleGuardTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        Mail::fake();
        config(['dumos.admin_emails' => ['alerts@dumosrx.com']]);

        $this->withoutMiddleware([
            \Illuminate\Routing\Middleware\ThrottleRequests::class,
        ]);
    }

    public function test_public_registration_rejects_client_supplied_role(): void
    {
        foreach (['super_admin', 'platform_admin', 'agent', 'admin'] as $idx => $role) {
            $email = "escalate-{$idx}@dumosrx.com";

            $this->postJson('/api/v1/register', [
                'first_name' => 'Test',
                'last_name' => 'Probe',
                'email' => $email,
                'password' => 'password123',
                'role' => $role,
            ])
                ->assertStatus(422)
                ->assertJsonValidationErrors('role');

            $this->assertDatabaseMissing('users', ['email' => $email]);
        }

        Mail::assertNothingSent();
    }

    public function test_bare_registration_defaults_to_specialist_and_alerts_super_admin(): void
    {
        $this->postJson('/api/v1/register', [
            'first_name' => 'Bare',
            'last_name' => 'User',
            'email' => 'bare-user@dumosrx.com',
            'password' => 'password123',
        ])->assertStatus(201);

        $user = User::where('email', 'bare-user@dumosrx.com')->firstOrFail();
        $this->assertSame('specialist', $user->role);

        Mail::assertSent(SuperAdminAlertMail::class, function (SuperAdminAlertMail $mail) {
            return str_contains($mail->alertTitle, 'bare-user@dumosrx.com');
        });
    }

    public function test_public_registration_can_be_paused_via_system_config(): void
    {
        SystemConfig::setVal('public_registration_enabled', false);

        $this->getJson('/api/v1/system-configs/public_registration_enabled')
            ->assertOk()
            ->assertJsonPath('data', false);

        $this->postJson('/api/v1/register', [
            'first_name' => 'Paused',
            'last_name' => 'User',
            'email' => 'paused@dumosrx.com',
            'password' => 'password123',
            'store_name' => 'Paused Store',
        ])
            ->assertStatus(403)
            ->assertJsonPath('error', 'registration_disabled');

        $this->assertDatabaseMissing('users', ['email' => 'paused@dumosrx.com']);

        SystemConfig::setVal('public_registration_enabled', true);

        $this->postJson('/api/v1/register', [
            'first_name' => 'Resumed',
            'last_name' => 'User',
            'email' => 'resumed@dumosrx.com',
            'password' => 'password123',
            'store_name' => 'Resumed Store',
        ])->assertStatus(201);
    }
}
