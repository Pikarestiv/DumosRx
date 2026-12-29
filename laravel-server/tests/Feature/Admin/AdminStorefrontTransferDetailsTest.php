<?php

namespace Tests\Feature\Admin;

use App\Models\Product;
use App\Models\Role;
use App\Models\StockBatch;
use App\Models\Store;
use App\Models\Storefront;
use App\Models\User;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Once;
use PHPUnit\Framework\Attributes\Test;
use Tests\Concerns\BuildsStorefrontPlans;
use Tests\TestCase;

/** Bank details saved as fields by an admin become the one payment_instructions text every reader already uses. */
class AdminStorefrontTransferDetailsTest extends TestCase
{
    use BuildsStorefrontPlans;
    use RefreshDatabase;

    private const DETAILS = [
        'transfer_bank_name' => 'GTBank',
        'transfer_account_number' => '0123456789',
        'transfer_account_name' => 'Zobia Pharmacy',
    ];

    private const COMPOSED = "Bank: GTBank\nAccount number: 0123456789\nAccount name: Zobia Pharmacy";

    protected User $owner;

    protected Store $store;

    protected User $admin;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RolesAndPermissionsSeeder::class);
        $this->grantStoreUrlToEveryPlan();
        [$this->owner, $this->store] = $this->storefrontOwner('zobia', 'pro');
        $this->storefrontRow($this->owner, $this->store, ['payment_instructions' => 'GTB 0123456789 Zobia']);
        $this->admin = User::create([
            'first_name' => 'Super', 'last_name' => 'Admin', 'email' => 'super@dumosrx.com', 'password' => bcrypt('password'),
            'role' => 'super_admin', 'role_id' => Role::where('slug', 'super_admin')->first()?->id, 'is_active' => true,
        ]);
        $this->withoutMiddleware([
            \App\Http\Middleware\CheckAccountStatus::class,
            \App\Http\Middleware\CheckPermission::class,
            \App\Http\Middleware\CheckSubscription::class,
            \App\Http\Middleware\EnsureEmailIsVerified::class,
            \Illuminate\Routing\Middleware\ThrottleRequests::class,
        ]);
    }

    private function save(array $body)
    {
        return $this->actingAs($this->admin)->putJson("/api/v1/admin/stores/{$this->store->id}/storefront/settings", $body);
    }

    private function storefront(): Storefront
    {
        return Storefront::where('user_id', $this->owner->id)->sole();
    }

    #[Test]
    public function saving_the_fields_stores_them_and_replaces_the_old_note_with_composed_text(): void
    {
        $this->save([...self::DETAILS, 'transfer_note' => 'MTN MoMo: 0803 000 0000'])->assertOk();

        $storefront = $this->storefront();
        $this->assertSame('GTBank', $storefront->transfer_bank_name);
        $this->assertSame('MTN MoMo: 0803 000 0000', $storefront->transfer_note);
        $this->assertSame(self::COMPOSED."\n\nMTN MoMo: 0803 000 0000", $storefront->payment_instructions);

        $this->actingAs($this->admin)->getJson("/api/v1/admin/stores/{$this->store->id}")
            ->assertJsonPath('storefront.transfer_account_number', '0123456789')
            ->assertJsonPath('storefront.transfer_account_name', 'Zobia Pharmacy')
            ->assertJsonPath('storefront.payment_instructions', self::COMPOSED."\n\nMTN MoMo: 0803 000 0000");
    }

    #[Test]
    public function changing_one_field_recomposes_with_the_others_already_saved(): void
    {
        $this->save(self::DETAILS)->assertOk();

        $this->save(['transfer_bank_name' => 'Access Bank'])->assertOk();

        $this->assertSame(
            "Bank: Access Bank\nAccount number: 0123456789\nAccount name: Zobia Pharmacy",
            $this->storefront()->payment_instructions,
        );
    }

    #[Test]
    public function the_labels_follow_the_language_the_store_opens_in(): void
    {
        $this->save([...self::DETAILS, 'locale' => 'fr'])->assertOk();

        $this->assertSame("Banque : GTBank\nNuméro de compte : 0123456789\nTitulaire du compte : Zobia Pharmacy", $this->storefront()->payment_instructions);

        $this->save(['locale' => 'en'])->assertOk();

        $this->assertSame(self::COMPOSED, $this->storefront()->payment_instructions);
    }

    #[Test]
    public function clearing_every_field_hides_transfer_like_an_empty_note_did(): void
    {
        $this->save(self::DETAILS)->assertOk();

        $this->save(array_fill_keys([...array_keys(self::DETAILS), 'transfer_note'], null))->assertOk();

        $this->assertNull($this->storefront()->payment_instructions);
        $this->assertNull($this->storefront()->transfer_bank_name);
    }

    #[Test]
    public function an_old_admin_tab_sending_only_the_note_wins_and_clears_the_fields(): void
    {
        $this->save(self::DETAILS)->assertOk();

        $this->save(['payment_instructions' => 'Pay at the counter', 'locale' => 'fr'])->assertOk();

        $storefront = $this->storefront();
        $this->assertSame('Pay at the counter', $storefront->payment_instructions);
        foreach (['transfer_bank_name', 'transfer_account_number', 'transfer_account_name', 'transfer_note'] as $field) {
            $this->assertNull($storefront->{$field});
        }
    }

    #[Test]
    public function the_owner_endpoint_cannot_write_the_fields_and_its_note_clears_them(): void
    {
        [$owner, $store] = $this->storefrontOwner('bigco', 'enterprise', ['store_type' => 'retail']);
        $this->storefrontRow($owner, $store, ['owner_style_enabled' => true, ...self::DETAILS, 'payment_instructions' => self::COMPOSED]);

        $this->actingAs($owner)->putJson('/api/v1/app/storefront-settings', ['transfer_bank_name' => 'Hacked'])->assertOk();
        $this->assertSame('GTBank', Storefront::where('user_id', $owner->id)->value('transfer_bank_name'));
        $this->assertSame(self::COMPOSED, Storefront::where('user_id', $owner->id)->value('payment_instructions'));

        $this->actingAs($owner)->putJson('/api/v1/app/storefront-settings', ['payment_instructions' => 'MoMo 677'])->assertOk();
        $saved = Storefront::where('user_id', $owner->id)->sole();
        $this->assertSame('MoMo 677', $saved->payment_instructions);
        $this->assertNull($saved->transfer_bank_name);
        $this->assertNull($saved->transfer_account_number);
    }

    #[Test]
    public function malformed_fields_are_refused_and_nothing_is_saved(): void
    {
        $this->save([...self::DETAILS, 'transfer_account_number' => '12'])->assertStatus(422)->assertJsonValidationErrors('transfer_account_number');
        $this->save([...self::DETAILS, 'transfer_account_number' => '0123<script>'])->assertStatus(422);
        $this->save([...self::DETAILS, 'transfer_bank_name' => str_repeat('b', 101)])->assertStatus(422);
        $this->save([...self::DETAILS, 'transfer_account_name' => str_repeat('n', 121)])->assertStatus(422);
        $this->save([...self::DETAILS, 'transfer_note' => str_repeat('x', 601)])->assertStatus(422)->assertJsonValidationErrors('transfer_note');

        $this->assertSame('GTB 0123456789 Zobia', $this->storefront()->payment_instructions);
        $this->assertNull($this->storefront()->transfer_bank_name);
    }

    #[Test]
    public function an_iban_with_spaces_and_dashes_is_accepted(): void
    {
        $this->save(['transfer_account_number' => 'CM21 1000-1000 0123'])->assertOk();

        $this->assertSame('Account number: CM21 1000-1000 0123', $this->storefront()->payment_instructions);
    }

    #[Test]
    public function the_public_storefront_and_the_order_page_show_the_composed_text_on_pro(): void
    {
        Mail::fake();
        $this->save(self::DETAILS)->assertOk();
        $product = Product::create([
            'name' => 'Bulb', 'selling_price' => 1500, 'is_active' => true, 'show_online' => true,
            'user_id' => $this->owner->id, 'store_id' => $this->store->id,
        ]);
        StockBatch::create([
            'product_id' => $product->id, 'user_id' => $this->owner->id, 'store_id' => $this->store->id,
            'batch_number' => 'B1', 'quantity' => 5, 'cost_price' => 10, 'expiry_date' => now()->addYear(),
        ]);

        $this->getJson('/api/v1/storefront/zobia')->assertOk()->assertJsonPath('storefront.payment_instructions', self::COMPOSED);

        $id = $this->postJson('/api/v1/storefront/zobia/checkout', [
            'customer_name' => 'Ada Obi', 'customer_phone' => '08030000000', 'payment_method' => 'transfer',
            'items' => [['product_id' => $product->id, 'quantity' => 1]],
        ])->assertCreated()->json('order.id');

        $this->assertSame(self::COMPOSED, $this->getJson("/api/v1/storefront/zobia/orders/{$id}")->json('order.payment_instructions'));
    }

    #[Test]
    public function a_starter_storefront_still_hides_the_transfer_text(): void
    {
        [$owner, $store] = $this->storefrontOwner('corner', 'starter', ['store_type' => 'pharmacy']);
        $this->storefrontRow($owner, $store)->forceFill(['owner_opted_in_at' => now(), 'opted_in_by' => 'owner'])->save();

        $this->actingAs($this->admin)->putJson("/api/v1/admin/stores/{$store->id}/storefront/settings", self::DETAILS)->assertOk();

        $this->assertSame(self::COMPOSED, Storefront::where('user_id', $owner->id)->value('payment_instructions'));
        $this->getJson('/api/v1/storefront/corner')->assertOk()->assertJsonPath('storefront.payment_instructions', null);
    }

    #[Test]
    public function before_the_migration_runs_the_fields_still_compose_the_note_and_nothing_errors(): void
    {
        Schema::dropColumns('storefronts', ['transfer_bank_name', 'transfer_account_number', 'transfer_account_name', 'transfer_note']);
        Once::flush();

        $this->save(self::DETAILS)->assertOk();
        $this->assertSame(self::COMPOSED, $this->storefront()->payment_instructions);

        $this->save(['payment_instructions' => 'Cash only'])->assertOk();
        $this->assertSame('Cash only', $this->storefront()->payment_instructions);

        $this->actingAs($this->admin)->getJson("/api/v1/admin/stores/{$this->store->id}")
            ->assertOk()
            ->assertJsonPath('storefront.transfer_bank_name', null);
    }

    #[Test]
    public function a_stale_tab_resending_the_same_text_keeps_the_fields(): void
    {
        $this->save(self::DETAILS)->assertOk();

        $this->save(['payment_instructions' => self::COMPOSED, 'tagline' => 'Open late'])->assertOk();

        $storefront = $this->storefront();
        $this->assertSame('Open late', $storefront->tagline);
        $this->assertSame(self::COMPOSED, $storefront->payment_instructions);
        $this->assertSame('GTBank', $storefront->transfer_bank_name);
        $this->assertSame('0123456789', $storefront->transfer_account_number);
    }

    #[Test]
    public function a_language_change_on_a_free_text_store_leaves_its_text_alone(): void
    {
        $this->save(['locale' => 'fr'])->assertOk();

        $this->assertSame('fr', $this->storefront()->locale);
        $this->assertSame('GTB 0123456789 Zobia', $this->storefront()->payment_instructions);
        $this->assertNull($this->storefront()->transfer_bank_name);
    }

    #[Test]
    public function the_fields_win_over_text_sent_in_the_same_save(): void
    {
        $this->save([...self::DETAILS, 'payment_instructions' => 'Old note'])->assertOk();

        $this->assertSame(self::COMPOSED, $this->storefront()->payment_instructions);
        $this->assertSame('GTBank', $this->storefront()->transfer_bank_name);
    }
}
