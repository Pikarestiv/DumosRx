<?php

namespace Tests\Feature;

use App\Models\Role;
use App\Models\Store;
use App\Models\User;
use App\Support\ReservedStoreSlugs;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class ReservedStoreSlugsTest extends TestCase
{
    use RefreshDatabase;

    private User $owner;

    protected function setUp(): void
    {
        parent::setUp();

        $this->seed(RolesAndPermissionsSeeder::class);
        $this->owner = User::create([
            'first_name' => 'Store', 'last_name' => 'Owner',
            'email' => 'owner-'.uniqid().'@dumosrx.com', 'password' => bcrypt('password'),
            'role' => 'store_owner', 'is_active' => true,
        ]);
        $this->withoutMiddleware([
            \App\Http\Middleware\CheckAccountStatus::class,
            \App\Http\Middleware\EnsureEmailIsVerified::class,
            \Illuminate\Routing\Middleware\ThrottleRequests::class,
        ]);
    }

    private function makeStore(?string $slug): Store
    {
        return Store::create([
            'user_id' => $this->owner->id,
            'name' => 'Corner Pharmacy',
            'store_slug' => $slug,
            'device_id' => 'TEST-'.uniqid(),
            'status' => 'Active',
        ]);
    }

    private function admin(): User
    {
        $role = Role::where('slug', 'platform_admin')->firstOrFail();

        return User::create([
            'first_name' => 'Test', 'last_name' => 'Admin',
            'email' => 'admin-'.uniqid().'@dumosrx.com', 'password' => bcrypt('password'),
            'role' => 'platform_admin', 'role_id' => $role->id, 'is_active' => true,
        ]);
    }

    public function test_the_admin_storefront_editor_refuses_every_reserved_slug_with_422(): void
    {
        $store = $this->makeStore(null);

        foreach ([...ReservedStoreSlugs::ALL, 'WWW', ' Api '] as $slug) {
            $this->actingAs($this->admin())
                ->putJson("/api/v1/admin/stores/{$store->id}/storefront", ['enabled' => true, 'store_slug' => $slug])
                ->assertStatus(422)
                ->assertJsonPath('message', fn (string $message) => str_contains($message, 'reserved'));
        }

        $this->assertNull($store->refresh()->store_slug);
        $this->assertFalse((bool) $store->online_store_enabled);
    }

    public function test_a_reserved_word_inside_a_longer_slug_is_still_allowed(): void
    {
        $store = $this->makeStore(null);

        $this->actingAs($this->admin())
            ->putJson("/api/v1/admin/stores/{$store->id}/storefront", ['enabled' => true, 'store_slug' => 'app-pharmacy'])
            ->assertOk()
            ->assertJson(['store_slug' => 'app-pharmacy']);
    }

    public function test_a_synced_or_direct_save_cannot_set_a_reserved_slug(): void
    {
        $fresh = $this->makeStore('admin');
        $this->assertNull($fresh->refresh()->store_slug);

        $named = $this->makeStore('corner-pharmacy');
        $named->store_slug = 'Mail';
        $named->save();
        $this->assertSame('corner-pharmacy', $named->refresh()->store_slug);
    }

    public function test_a_store_that_already_holds_a_reserved_slug_keeps_it_through_unrelated_edits(): void
    {
        $legacy = $this->makeStore('placeholder');
        DB::table('stores')->where('id', $legacy->id)->update(['store_slug' => 'app']);

        $legacy->refresh()->update(['name' => 'Renamed Pharmacy']);
        $this->actingAs($this->admin())
            ->putJson("/api/v1/admin/stores/{$legacy->id}/storefront", ['enabled' => true, 'store_slug' => 'app'])
            ->assertOk();

        $this->assertSame('app', $legacy->refresh()->store_slug);
        $this->assertSame('Renamed Pharmacy', $legacy->name);
    }

    public function test_check_slug_reports_a_reserved_slug_as_unavailable(): void
    {
        $this->actingAs($this->owner)
            ->getJson('/api/v1/stores/check-slug?slug=Downloads')
            ->assertOk()
            ->assertJson(['available' => false, 'slug' => 'downloads']);

        $this->actingAs($this->owner)
            ->getJson('/api/v1/stores/check-slug?slug=koscent')
            ->assertJson(['available' => true]);
    }

    public function test_the_report_command_lists_stores_holding_a_reserved_slug_without_changing_them(): void
    {
        $legacy = $this->makeStore('placeholder');
        DB::table('stores')->where('id', $legacy->id)->update(['store_slug' => 'www']);
        $this->makeStore('koscent');

        $this->artisan('stores:reserved-slugs')
            ->expectsOutputToContain('www')
            ->doesntExpectOutputToContain('koscent')
            ->assertExitCode(0);

        $this->assertSame('www', $legacy->refresh()->store_slug);
    }

    public function test_the_list_matches_the_subdomains_the_web_htaccess_never_rewrites(): void
    {
        $htaccess = file_get_contents(base_path('../web/public/.htaccess'));
        preg_match_all('/\(\?!\(\?:([a-z|]+)\)\\\\\.\)/', $htaccess, $matches);

        $this->assertNotEmpty($matches[1]);
        foreach ($matches[1] as $alternation) {
            $this->assertEqualsCanonicalizing(ReservedStoreSlugs::ALL, explode('|', $alternation));
        }
    }
}
