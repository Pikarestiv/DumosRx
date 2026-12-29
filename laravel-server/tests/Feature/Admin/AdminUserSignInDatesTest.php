<?php

namespace Tests\Feature\Admin;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

class AdminUserSignInDatesTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        $this->withoutMiddleware([
            \App\Http\Middleware\CheckAccountStatus::class,
            \App\Http\Middleware\EnsureEmailIsVerified::class,
            \Illuminate\Routing\Middleware\ThrottleRequests::class,
        ]);
    }

    private function makeUser(string $email, string $role, array $extra = []): User
    {
        return User::create(array_merge([
            'first_name' => 'A', 'last_name' => 'B', 'email' => $email,
            'password' => bcrypt('password'), 'role' => $role,
        ], $extra));
    }

    #[Test]
    public function the_users_list_sends_the_sign_in_and_join_instants_separately_as_iso_timestamps(): void
    {
        $admin = $this->makeUser('super@dumosrx.com', 'super_admin');
        $joined = Carbon::parse('2026-03-01 08:15:00', 'UTC');
        $signedIn = Carbon::parse('2026-12-20 14:30:00', 'UTC');
        $owner = $this->makeUser('owner@dumosrx.com', 'store_owner', ['last_login_at' => $signedIn]);
        $owner->forceFill(['created_at' => $joined])->save();

        $row = collect($this->actingAs($admin)->getJson('/api/v1/admin/users?search=owner@dumosrx.com')->assertOk()->json('data'))
            ->firstWhere('id', $owner->id);

        $this->assertTrue($signedIn->equalTo(Carbon::parse($row['last_login_at'])));
        $this->assertTrue($joined->equalTo(Carbon::parse($row['created_at'])));
        $this->assertSame('Mar 01, 2026', $row['joinedAt']);
        $this->assertNotSame('Never', $row['lastActive']);
    }

    #[Test]
    public function a_user_who_never_signed_in_has_a_null_sign_in_instant_and_keeps_the_legacy_never_label(): void
    {
        $admin = $this->makeUser('super@dumosrx.com', 'super_admin');
        $owner = $this->makeUser('fresh@dumosrx.com', 'store_owner');

        $row = collect($this->actingAs($admin)->getJson('/api/v1/admin/users?search=fresh@dumosrx.com')->assertOk()->json('data'))
            ->firstWhere('id', $owner->id);

        $this->assertNull($row['last_login_at']);
        $this->assertNotNull($row['created_at']);
        $this->assertSame('Never', $row['lastActive']);
    }
}
