<?php

namespace Tests\Feature;

use App\Models\SystemConfig;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

class UnverifiedAccountSyncReadsTest extends TestCase
{
    use RefreshDatabase;

    #[Test]
    #[DataProvider('getSyncRoutes')]
    public function an_unverified_account_is_refused_on_the_get_sync_routes(string $path): void
    {
        SystemConfig::setVal('require_email_verification', true);
        $user = User::create([
            'first_name' => 'Un',
            'last_name' => 'Verified',
            'email' => 'unverified@example.com',
            'password' => bcrypt('password'),
            'role' => 'store_owner',
            'is_active' => true,
        ]);

        $this->actingAs($user)->getJson("/api/v1/app/sync/{$path}")
            ->assertForbidden()
            ->assertJsonPath('error', 'email_not_verified');
    }

    public static function getSyncRoutes(): array
    {
        return ['counts' => ['counts'], 'peer-freshness' => ['peer-freshness']];
    }
}
