<?php

namespace Tests\Feature\Admin;

use App\Models\Role;
use App\Models\Store;
use App\Models\User;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use PHPUnit\Framework\Attributes\Test;
use Tests\Concerns\BuildsStorefrontPlans;
use Tests\TestCase;

/** The storefront block of GET /admin/stores/{id}: the plan, what it allows, and when storefronts last shipped. */
class AdminStoreStorefrontPayloadTest extends TestCase
{
    use BuildsStorefrontPlans;
    use RefreshDatabase;

    private const ENTITLEMENT_KEYS = [
        'allowed_presets', 'custom_accent_colour', 'checkout_whatsapp', 'checkout_transfer_mobile_money',
        'services_on_storefront', 'visitor_language_switch', 'owner_self_edit_look', 'max_online_products',
    ];

    protected User $admin;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RolesAndPermissionsSeeder::class);
        $this->grantStoreUrlToEveryPlan();
        $this->admin = User::create([
            'first_name' => 'Super', 'last_name' => 'Admin', 'email' => 'super@dumosrx.com', 'password' => bcrypt('password'),
            'role' => 'super_admin', 'role_id' => Role::where('slug', 'super_admin')->first()?->id, 'is_active' => true,
        ]);
        $this->withoutMiddleware([
            \App\Http\Middleware\CheckAccountStatus::class,
            \App\Http\Middleware\EnsureEmailIsVerified::class,
            \Illuminate\Routing\Middleware\ThrottleRequests::class,
        ]);
    }

    private function storefrontBlock(Store $store): array
    {
        return $this->actingAs($this->admin)->getJson("/api/v1/admin/stores/{$store->id}")->assertOk()->json('storefront');
    }

    #[Test]
    public function a_starter_pharmacy_gets_its_default_style_only_and_no_transfer_checkout(): void
    {
        [, $store] = $this->storefrontOwner('corner', 'starter', ['store_type' => 'pharmacy']);

        $block = $this->storefrontBlock($store);

        $this->assertSame('starter', $block['plan']);
        $this->assertEqualsCanonicalizing(self::ENTITLEMENT_KEYS, array_keys($block['entitlements']));
        $this->assertSame(['clinic'], $block['entitlements']['allowed_presets']);
        $this->assertFalse($block['entitlements']['checkout_transfer_mobile_money']);
        $this->assertTrue($block['entitlements']['checkout_whatsapp']);
        $this->assertFalse($block['entitlements']['custom_accent_colour']);
        $this->assertSame(50, $block['entitlements']['max_online_products']);
    }

    #[Test]
    public function a_pro_store_gets_the_curated_styles_and_transfers_but_no_own_colour(): void
    {
        [, $store] = $this->storefrontOwner('midtown', 'pro');

        $block = $this->storefrontBlock($store);

        $this->assertSame('pro', $block['plan']);
        $this->assertSame(['workshop', 'clinic', 'market'], $block['entitlements']['allowed_presets']);
        $this->assertTrue($block['entitlements']['checkout_transfer_mobile_money']);
        $this->assertFalse($block['entitlements']['custom_accent_colour']);
        $this->assertFalse($block['entitlements']['visitor_language_switch']);
        $this->assertSame(300, $block['entitlements']['max_online_products']);
    }

    #[Test]
    public function an_enterprise_store_gets_every_style_its_own_colour_and_no_product_cap(): void
    {
        [, $store] = $this->storefrontOwner('bigco', 'enterprise');

        $block = $this->storefrontBlock($store);

        $this->assertSame('enterprise', $block['plan']);
        $this->assertContains('grove', $block['entitlements']['allowed_presets']);
        $this->assertTrue($block['entitlements']['custom_accent_colour']);
        $this->assertTrue($block['entitlements']['visitor_language_switch']);
        $this->assertTrue($block['entitlements']['owner_self_edit_look']);
        $this->assertNull($block['entitlements']['max_online_products']);
    }

    #[Test]
    public function a_lapsed_enterprise_store_past_its_grace_period_reads_as_free(): void
    {
        [$owner, $store] = $this->storefrontOwner('lapsed', null);
        $this->subscribe($owner, 'enterprise', now()->subDays(10));

        $block = $this->storefrontBlock($store);

        $this->assertSame('free', $block['plan']);
        $this->assertSame([], $block['entitlements']['allowed_presets']);
        $this->assertFalse($block['entitlements']['custom_accent_colour']);
        $this->assertFalse($block['entitlements']['checkout_whatsapp']);
    }

    #[Test]
    public function last_published_at_is_null_until_a_rebuild_reports_it_shipped(): void
    {
        config(['dumos.storefront.rebuild_token' => 'rebuild-secret']);
        [, $store] = $this->storefrontOwner('fresh', 'pro');

        $this->assertNull($this->storefrontBlock($store)['last_published_at']);

        Carbon::setTestNow('2026-12-29 06:40:00');
        $this->withHeaders(['X-Storefront-Rebuild-Token' => 'rebuild-secret'])
            ->postJson('/api/v1/internal/storefront/rebuild-complete')
            ->assertOk();
        Carbon::setTestNow();

        $this->assertSame('2026-12-29T06:40:00+00:00', $this->storefrontBlock($store)['last_published_at']);
    }

    #[Test]
    public function a_rejected_rebuild_callback_records_no_publish_time(): void
    {
        config(['dumos.storefront.rebuild_token' => 'rebuild-secret']);
        [, $store] = $this->storefrontOwner('fresh', 'pro');

        $this->withHeaders(['X-Storefront-Rebuild-Token' => 'wrong'])
            ->postJson('/api/v1/internal/storefront/rebuild-complete')
            ->assertStatus(401);

        $this->assertNull($this->storefrontBlock($store)['last_published_at']);
    }

    #[Test]
    public function a_store_with_no_storefront_row_reports_empty_transfer_details(): void
    {
        [, $store] = $this->storefrontOwner('bare', 'pro');

        $block = $this->storefrontBlock($store);

        foreach (['transfer_bank_name', 'transfer_account_number', 'transfer_account_name', 'transfer_note'] as $field) {
            $this->assertArrayHasKey($field, $block);
            $this->assertNull($block[$field]);
        }
    }
}
