<?php

namespace Tests\Feature;

use App\Models\OnlineOrder;
use App\Models\Product;
use App\Models\StockBatch;
use App\Models\Store;
use App\Models\StorefrontPaymentIntent;
use App\Models\SystemConfig;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Tests\Concerns\BuildsStorefrontPlans;
use Tests\TestCase;

/** Storefront catalog and checkout keep inventory availability (skipped when untracked) apart from business availability (always enforced). */
class StorefrontMenuItemAvailabilityTest extends TestCase
{
    use BuildsStorefrontPlans;
    use RefreshDatabase;

    private const PAYSTACK_SECRET = 'sk_test_menu_items';

    private Store $store;

    private Product $pizza;

    protected function setUp(): void
    {
        parent::setUp();
        $this->grantEveryStorefrontEntitlementToEveryPlan();
        config(['payment.paystack.secret_key' => self::PAYSTACK_SECRET]);
        Mail::fake();
        Http::preventStrayRequests();
        SystemConfig::setVal('subscription_plans', ['tiers' => ['free' => ['features' => ['store_url' => true]]]]);

        $owner = User::create([
            'first_name' => 'Menu', 'last_name' => 'Owner', 'email' => 'menu-owner@dumosrx.com',
            'password' => bcrypt('password'), 'role' => 'store_owner',
        ]);
        $this->store = Store::create([
            'user_id' => $owner->id, 'name' => 'Pizzeria', 'store_slug' => 'pizzeria', 'store_type' => 'restaurant',
            'device_id' => 'WEB-PIZZERIA', 'currency' => 'NGN', 'online_store_enabled' => true, 'paystack_subaccount_code' => 'ACCT_pizza',
        ]);
        $this->pizza = $this->product('chicken pizza', ['track_stock' => false, 'strength' => 'Medium', 'selling_price' => 4500]);

        $this->withoutMiddleware([\Illuminate\Routing\Middleware\ThrottleRequests::class]);
    }

    private function product(string $name, array $attributes = []): Product
    {
        return Product::create([
            'name' => $name, 'selling_price' => 1000, 'is_active' => true, 'show_online' => true,
            'user_id' => $this->store->user_id, 'store_id' => $this->store->id, ...$attributes,
        ]);
    }

    private function stock(Product $product, int $quantity): void
    {
        StockBatch::create([
            'product_id' => $product->id, 'user_id' => $this->store->user_id, 'store_id' => $this->store->id,
            'batch_number' => 'B-'.$product->id, 'quantity' => $quantity, 'cost_price' => 10, 'expiry_date' => now()->addYear(),
        ]);
    }

    private function listed(string $endpoint, Product $product): array
    {
        $rows = $endpoint === 'landing'
            ? $this->getJson('/api/v1/storefront/pizzeria')->assertOk()->json('products')
            : $this->getJson('/api/v1/storefront/pizzeria/products')->assertOk()->json('data');

        return collect($rows)->firstWhere('id', $product->id);
    }

    private function checkout(Product $product, int $quantity = 1, array $extra = [])
    {
        return $this->postJson('/api/v1/storefront/pizzeria/checkout', [
            'customer_name' => 'Ada', 'customer_phone' => '08000000000', 'payment_method' => 'in_store',
            'items' => [['product_id' => $product->id, 'quantity' => $quantity]], ...$extra,
        ]);
    }

    private function stockedJuice(): Product
    {
        $juice = $this->product('Apple juice', ['selling_price' => 4500]);
        $this->stock($juice, 10);

        return $juice;
    }

    private function paystackIntent(Product $product): void
    {
        StorefrontPaymentIntent::create([
            'store_id' => $this->store->id, 'reference' => 'SF-MENU-1', 'provider' => 'paystack', 'amount' => 4500,
            'currency' => 'NGN', 'status' => 'pending', 'customer_email' => 'buyer@example.com',
            'items' => [['product_id' => $product->id, 'quantity' => 1, 'unit_price' => 4500, 'subtotal' => 4500]],
        ]);
    }

    private function paystackCheckout(Product $product)
    {
        return $this->checkout($product, 1, ['payment_method' => 'paystack', 'paystack_reference' => 'SF-MENU-1']);
    }

    private function verifiedPayment(): \GuzzleHttp\Promise\PromiseInterface
    {
        return Http::response(['status' => true, 'data' => ['status' => 'success', 'amount' => 450000, 'currency' => 'NGN']], 200);
    }

    public function test_an_untracked_item_with_no_stock_is_listed_as_in_stock(): void
    {
        foreach (['landing', 'catalog'] as $endpoint) {
            $row = $this->listed($endpoint, $this->pizza);
            $this->assertTrue($row['in_stock'], $endpoint);
            $this->assertTrue($row['is_available'], $endpoint);
            $this->assertArrayNotHasKey('stock_quantity', $row, $endpoint);
        }
    }

    public function test_an_untracked_item_is_not_demoted_by_in_stock_first_ordering(): void
    {
        $this->pizza->update(['name' => 'Zesty pizza']);
        $this->product('Apple juice');

        $names = collect($this->getJson('/api/v1/storefront/pizzeria/products')->assertOk()->json('data'))->pluck('name')->all();

        $this->assertSame(['Zesty pizza', 'Apple juice'], $names);
    }

    public function test_an_unavailable_item_shows_not_in_stock_even_with_stock(): void
    {
        $juice = $this->product('Apple juice', ['is_available' => false]);
        $this->stock($juice, 10);

        foreach (['landing', 'catalog'] as $endpoint) {
            $row = $this->listed($endpoint, $juice);
            $this->assertFalse($row['in_stock'], $endpoint);
            $this->assertFalse($row['is_available'], $endpoint);
            $this->assertEquals(10, $row['stock_quantity'], $endpoint);
        }
    }

    public function test_checkout_accepts_an_untracked_item_with_no_stock(): void
    {
        $this->checkout($this->pizza, 3, ['items' => [['product_id' => $this->pizza->id, 'quantity' => 3, 'unit_price' => 1]]])
            ->assertCreated();

        $item = DB::table('online_order_items')->sole();
        $this->assertEquals(4500, $item->unit_price);
        $this->assertEquals(13500, OnlineOrder::sole()->total_amount);
    }

    public function test_checkout_refuses_an_unavailable_untracked_item(): void
    {
        $this->pizza->update(['is_available' => false]);

        $this->checkout($this->pizza)->assertStatus(422)->assertJsonPath('message', 'chicken pizza is not available right now.');

        $this->assertDatabaseCount('online_orders', 0);
    }

    public function test_checkout_refuses_an_unavailable_tracked_item_with_stock(): void
    {
        $juice = $this->product('Apple juice', ['is_available' => false]);
        $this->stock($juice, 10);

        $this->checkout($juice)->assertStatus(422)->assertJsonPath('message', 'Apple juice is not available right now.');

        $this->assertDatabaseCount('online_orders', 0);
    }

    public function test_an_item_marked_unavailable_while_payment_verifies_is_refused_and_refunded(): void
    {
        $juice = $this->stockedJuice();
        $this->paystackIntent($juice);
        Http::fake([
            'api.paystack.co/transaction/verify/*' => function () use ($juice) {
                Product::whereKey($juice->id)->update(['is_available' => false]);

                return $this->verifiedPayment();
            },
            'api.paystack.co/refund' => Http::response(['status' => true, 'message' => 'Refund processed'], 200),
        ]);

        $response = $this->paystackCheckout($juice);

        $this->assertNotSame(201, $response->status());
        $this->assertDatabaseCount('online_orders', 0);
        Http::assertSent(fn ($request) => $request->url() === 'https://api.paystack.co/refund' && $request['transaction'] === 'SF-MENU-1');
    }

    public function test_a_paystack_paid_order_for_an_item_flipped_unavailable_is_refunded(): void
    {
        $juice = $this->stockedJuice();
        $this->paystackIntent($juice);
        $juice->update(['is_available' => false]);
        Http::fake([
            'api.paystack.co/transaction/verify/*' => $this->verifiedPayment(),
            'api.paystack.co/refund' => Http::response(['status' => true, 'message' => 'Refund processed'], 200),
        ]);

        $response = $this->paystackCheckout($juice);

        $this->assertNotSame(201, $response->status());
        $this->assertDatabaseCount('online_orders', 0);
        Http::assertSent(fn ($request) => $request->url() === 'https://api.paystack.co/refund' && $request['transaction'] === 'SF-MENU-1');
    }

    public function test_a_pharmacy_item_still_needs_stock(): void
    {
        $this->store->update(['store_type' => 'pharmacy']);
        $paracetamol = $this->product('paracetamol');

        $this->checkout($paracetamol)->assertStatus(422)->assertJsonPath('message', 'Insufficient stock for paracetamol.');
    }

    public function test_the_order_lookup_names_the_size_outside_pharmacies(): void
    {
        $order = $this->checkout($this->pizza)->assertCreated()->json('order.id');

        $this->getJson("/api/v1/storefront/pizzeria/orders/{$order}")->assertOk()
            ->assertJsonPath('order.items.0.product_name', 'chicken pizza – Medium');

        $this->store->update(['store_type' => 'pharmacy']);
        $this->pizza->update(['name' => 'paracetamol', 'strength' => '500mg', 'track_stock' => null]);

        $this->getJson("/api/v1/storefront/pizzeria/orders/{$order}")->assertOk()
            ->assertJsonPath('order.items.0.product_name', 'paracetamol');
    }
}
