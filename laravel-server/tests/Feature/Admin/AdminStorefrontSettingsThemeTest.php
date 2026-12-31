<?php

namespace Tests\Feature\Admin;

use App\Models\ActivityLog;
use App\Models\Role;
use App\Models\Store;
use App\Models\Storefront;
use App\Models\User;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use PHPUnit\Framework\Attributes\Test;
use Tests\Concerns\BuildsStorefrontPlans;
use Tests\TestCase;

/** PUT /admin/stores/{id}/storefront/settings takes the style too, so the admin form saves look and details in one request. */
class AdminStorefrontSettingsThemeTest extends TestCase
{
    use BuildsStorefrontPlans;
    use RefreshDatabase;

    protected User $owner;

    protected Store $store;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RolesAndPermissionsSeeder::class);
        $this->grantEveryStorefrontEntitlementToEveryPlan();
        [$this->owner, $this->store] = $this->storefrontOwner('divamax', null);
        $this->storefrontRow($this->owner, $this->store, ['theme' => 'workshop']);
        $this->withoutMiddleware([
            \App\Http\Middleware\CheckAccountStatus::class,
            \App\Http\Middleware\EnsureEmailIsVerified::class,
            \Illuminate\Routing\Middleware\ThrottleRequests::class,
        ]);
    }

    private function admin(string $roleSlug): User
    {
        return User::create([
            'first_name' => 'Test', 'last_name' => ucfirst($roleSlug), 'email' => "{$roleSlug}@dumosrx.com",
            'password' => bcrypt('password'), 'role' => $roleSlug,
            'role_id' => Role::where('slug', $roleSlug)->first()?->id, 'is_active' => true,
        ]);
    }

    private function save(User $actor, array $body)
    {
        return $this->actingAs($actor)->putJson("/api/v1/admin/stores/{$this->store->id}/storefront/settings", $body);
    }

    private function storefront(): Storefront
    {
        return Storefront::where('user_id', $this->owner->id)->sole();
    }

    #[Test]
    public function the_style_and_the_details_save_in_one_request_with_one_log_row_each(): void
    {
        $this->save($this->admin('super_admin'), ['theme' => 'market', 'tagline' => 'Fresh every day'])->assertOk();

        $this->assertSame('market', $this->storefront()->theme);
        $this->assertSame('Fresh every day', $this->storefront()->tagline);
        $this->assertNotNull($this->storefront()->style_dirty_at);
        $this->assertSame(1, ActivityLog::where('action', 'STOREFRONT_THEME_CHANGED')->count());
        $this->assertSame(1, ActivityLog::where('action', 'STOREFRONT_SETTINGS_CHANGED')->count());
        $this->assertStringContainsString("from 'workshop' to 'market'", ActivityLog::where('action', 'STOREFRONT_THEME_CHANGED')->value('description'));
    }

    #[Test]
    public function a_classic_colour_id_is_accepted_as_the_style(): void
    {
        $this->save($this->admin('super_admin'), ['theme' => 'navy'])->assertOk();

        $this->assertSame('navy', $this->storefront()->theme);
        $this->assertSame(0, ActivityLog::where('action', 'STOREFRONT_SETTINGS_CHANGED')->count());
    }

    #[Test]
    public function sending_the_current_style_logs_no_theme_change(): void
    {
        $this->save($this->admin('super_admin'), ['theme' => 'workshop', 'tagline' => 'Same look'])->assertOk();

        $this->assertSame(0, ActivityLog::where('action', 'STOREFRONT_THEME_CHANGED')->count());
        $this->assertSame('Same look', $this->storefront()->tagline);
    }

    #[Test]
    public function an_unknown_style_is_refused_and_nothing_in_the_request_is_saved(): void
    {
        $this->save($this->admin('super_admin'), ['theme' => 'neon', 'tagline' => 'Never saved'])
            ->assertStatus(422)
            ->assertJsonValidationErrors('theme');

        $this->assertSame('workshop', $this->storefront()->theme);
        $this->assertNull($this->storefront()->tagline);
    }

    #[Test]
    public function an_admin_who_is_not_a_super_admin_cannot_change_the_style(): void
    {
        $this->save($this->admin('admin'), ['theme' => 'market'])->assertForbidden();

        $this->assertSame('workshop', $this->storefront()->theme);
    }

    #[Test]
    public function when_the_details_fail_to_save_the_style_and_its_log_row_roll_back(): void
    {
        Storefront::saving(function (Storefront $storefront) {
            if ($storefront->isDirty('tagline')) {
                throw new \RuntimeException('Disk full');
            }
        });

        $this->save($this->admin('super_admin'), ['theme' => 'market', 'tagline' => 'Never saved'])->assertStatus(500);

        $this->assertSame('workshop', $this->storefront()->theme);
        $this->assertNull($this->storefront()->tagline);
        $this->assertSame(0, ActivityLog::where('action', 'STOREFRONT_THEME_CHANGED')->count());
    }
}
