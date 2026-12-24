<?php

namespace Tests\Feature;

use App\Mail\PasswordResetEmail;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

class ForgotPasswordLinkTest extends TestCase
{
    use RefreshDatabase;

    private function requestLink(User $user): array
    {
        Mail::fake();
        config(['app.frontend_url' => 'https://frontend.test']);

        $this->postJson('/api/v1/forgot-password', ['email' => $user->email])->assertOk();

        $resetUrl = null;
        Mail::assertQueued(PasswordResetEmail::class, function (PasswordResetEmail $mail) use (&$resetUrl, $user) {
            $resetUrl = $mail->resetUrl;

            return $mail->hasTo($user->email);
        });
        $this->assertStringStartsWith('https://frontend.test/reset-password?token=', $resetUrl);
        parse_str((string) parse_url($resetUrl, PHP_URL_QUERY), $query);

        return $query;
    }

    private function makeUser(): User
    {
        return User::create([
            'first_name' => 'Ada', 'last_name' => 'Owner', 'email' => 'ada@shop.test',
            'password' => bcrypt('old-password'), 'role' => 'store_owner',
        ]);
    }

    #[Test]
    public function the_emailed_link_resets_the_password_once(): void
    {
        $user = $this->makeUser();
        $query = $this->requestLink($user);
        $payload = ['token' => $query['token'], 'email' => $query['email'], 'password' => 'brand-new-pass', 'password_confirmation' => 'brand-new-pass'];

        $this->postJson('/api/v1/reset-password', $payload)->assertOk();
        $this->assertTrue(Hash::check('brand-new-pass', $user->fresh()->password));

        $this->postJson('/api/v1/reset-password', $payload)->assertStatus(400);
    }

    #[Test]
    public function the_link_expires_after_sixty_minutes(): void
    {
        $user = $this->makeUser();
        $query = $this->requestLink($user);

        $this->travel(61)->minutes();

        $this->postJson('/api/v1/reset-password', [
            'token' => $query['token'], 'email' => $query['email'],
            'password' => 'brand-new-pass', 'password_confirmation' => 'brand-new-pass',
        ])->assertStatus(400)->assertJsonPath('message', 'Reset token has expired.');
        $this->assertTrue(Hash::check('old-password', $user->fresh()->password));
    }
}
