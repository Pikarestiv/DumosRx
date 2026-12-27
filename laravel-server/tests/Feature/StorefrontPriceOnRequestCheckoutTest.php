<?php

namespace Tests\Feature;

use App\Models\OnlineOrder;
use App\Models\Product;
use App\Models\ProductAddon;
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

/** A-485: a product whose price is not positive is "price on request" and can never be ordered or paid for online. */
class StorefrontPriceOnRequestCheckoutTest extends TestCase
{
    use BuildsStorefrontPlans;
    use RefreshDatabase;

    private Store $store;

    private Product $pizza;

    protected function setUp(): void
    {
        parent::setUp();
        $this->grantEveryStorefrontEntitlementToEveryPlan();
        config(['payment.paystack.secret_key' => 'sk_test_price_on_request']);
        Mail::fake();
        Http::preventStrayRequests();
        SystemConfig::setVal('subscription_plans', ['tiers' => ['free' => ['features' => ['store_url' => true]]]]);

        $owner = User::create([
            'first_name' => 'Ask', 'last_name' => 'Owner', 'email' => 'ask-owner@dumosrx.com',
            'password' => bcrypt('password'), 'role' => 'store_owner',
        ]);
        $this->store = Store::create([
            'user_id' => $owner->id, 'name' => 'Ask Kitchen', 'store_slug' => 'ask-kitchen', 'store_type' => 'restaurant',
            'device_id' => 'WEB-ASK', 'currency' => 'NGN', 'online_store_enabled' => true, 'paystack_subaccount_code' => 'ACCT_ask',
        ]);
        $this->pizza = $this->product('Pepperoni pizza', ['selling_price' => 4500]);

        $this->withoutMiddleware([\Illuminate\Routing\Middleware\ThrottleRequests::class]);
    }

    private function product(string $name, array $attributes = []): Product
    {
        return Product::create([
            'name' => $name, 'selling_price' => 1000, 'is_active' => true, 'show_online' => true, 'track_stock' => false,
            'user_id' => $this->store->user_id, 'store_id' => $this->store->id, ...$attributes,
        ]);
    }

    private function checkout(array $items, array $extra = [])
    {
        return $this->postJson('/api/v1/storefront/ask-kitchen/checkout', [
            'customer_name' => 'Ada', 'customer_phone' => '08000000000', 'payment_method' => 'in_store',
            'items' => $items, ...$extra,
        ]);
    }

    public static function priceOnRequestPrices(): array
    {
        return ['zero' => [0], 'negative' => [-50]];
    }

    /** @dataProvider priceOnRequestPrices */
    public function test_checkout_refuses_a_price_on_request_product(float $price): void
    {
        $quote = $this->product('Wedding cake', ['selling_price' => $price]);

        $this->checkout([
            ['product_id' => $this->pizza->id, 'quantity' => 1],
            ['product_id' => $quote->id, 'quantity' => 2, 'unit_price' => 1],
        ])->assertStatus(422)->assertExactJson(['message' => 'Ask the store for the price of Wedding cake.']);

        $this->assertDatabaseCount('online_orders', 0);
        $this->assertDatabaseCount('online_order_items', 0);
    }

    public function test_payment_initialization_refuses_a_price_on_request_product_without_calling_the_provider(): void
    {
        $quote = $this->product('Wedding cake', ['selling_price' => 0]);

        $this->postJson('/api/v1/storefront/ask-kitchen/checkout/initialize', [
            'customer_email' => 'ada@example.com',
            'items' => [['product_id' => $this->pizza->id, 'quantity' => 1], ['product_id' => $quote->id, 'quantity' => 1]],
        ])->assertStatus(422)->assertJsonPath('message', 'Ask the store for the price of Wedding cake.');

        $this->assertDatabaseCount('storefront_payment_intents', 0);
        Http::assertNothingSent();
    }

    public function test_a_price_on_request_size_is_refused_while_its_priced_sibling_is_ordered(): void
    {
        $small = $this->product('Jollof rice', ['variant_group' => 'jollof rice', 'strength' => 'Small', 'selling_price' => 2000]);
        $party = $this->product('Jollof rice', ['variant_group' => 'jollof rice', 'strength' => 'Party tray', 'selling_price' => 0]);

        $this->checkout([['product_id' => $party->id, 'quantity' => 1]])
            ->assertStatus(422)->assertJsonPath('message', 'Ask the store for the price of Jollof rice.');
        $this->assertDatabaseCount('online_orders', 0);

        $this->checkout([['product_id' => $small->id, 'quantity' => 2]])->assertCreated();
        $this->assertEquals(4000, OnlineOrder::sole()->total_amount);
    }

    public function test_a_free_add_on_on_a_priced_item_is_still_ordered_at_no_charge(): void
    {
        $napkins = $this->product('Napkins', ['is_addon' => true, 'show_online' => false, 'selling_price' => 0]);
        $sauce = $this->product('House sauce', ['is_addon' => true, 'show_online' => false, 'selling_price' => 300]);
        foreach ([[$napkins, null], [$sauce, '0.00']] as [$addon, $override]) {
            ProductAddon::create([
                'store_id' => $this->store->id, 'parent_product_id' => $this->pizza->id, 'addon_product_id' => $addon->id,
                'price_override' => $override, 'sort_order' => 0, '_version' => 1, '_synced' => false, '_deleted' => false,
            ]);
        }

        $this->checkout([[
            'product_id' => $this->pizza->id, 'quantity' => 2,
            'addons' => [['product_id' => $napkins->id, 'per_unit_quantity' => 1], ['product_id' => $sauce->id, 'per_unit_quantity' => 1]],
        ]])->assertCreated();

        $this->assertEquals(9000, OnlineOrder::sole()->total_amount);
        $this->assertEquals(
            [0.0, 0.0],
            DB::table('online_order_items')->whereNotNull('parent_line_id')->pluck('subtotal')->map(fn ($v) => (float) $v)->all(),
        );
    }

    private function paystackIntent(string $reference): void
    {
        StorefrontPaymentIntent::create([
            'store_id' => $this->store->id, 'reference' => $reference, 'provider' => 'paystack', 'amount' => 4500,
            'currency' => 'NGN', 'status' => 'pending', 'customer_email' => 'ada@example.com',
            'items' => [['product_id' => $this->pizza->id, 'quantity' => 1, 'unit_price' => 4500, 'subtotal' => 4500]],
        ]);
    }

    private function paystackCheckout(string $reference)
    {
        return $this->checkout(
            [['product_id' => $this->pizza->id, 'quantity' => 1]],
            ['payment_method' => 'paystack', 'paystack_reference' => $reference],
        );
    }

    private function assertRefundedOnceAndResubmitRefused(string $reference): void
    {
        $this->paystackCheckout($reference)
            ->assertStatus(422)
            ->assertJsonPath('refunded', true);

        $this->assertSame('refunded', StorefrontPaymentIntent::where('reference', $reference)->value('status'));
        $this->assertDatabaseCount('online_orders', 0);
        $this->assertDatabaseCount('online_order_items', 0);
        $refunds = fn () => Http::recorded(fn ($request) => $request->url() === 'https://api.paystack.co/refund' && $request['transaction'] === $reference);
        $this->assertCount(1, $refunds());

        $this->paystackCheckout($reference)
            ->assertStatus(422)
            ->assertExactJson(['message' => 'Ask the store for the price of Pepperoni pizza.']);

        $this->assertCount(1, $refunds());
        $this->assertDatabaseCount('online_orders', 0);
    }

    private function verifiedPayment(): \GuzzleHttp\Promise\PromiseInterface
    {
        return Http::response(['status' => true, 'data' => ['status' => 'success', 'amount' => 450000, 'currency' => 'NGN']], 200);
    }

    public function test_a_product_repriced_to_zero_while_payment_verifies_is_refused_and_refunded(): void
    {
        $this->paystackIntent('SF-ASK-1');
        Http::fake([
            'api.paystack.co/transaction/verify/*' => function () {
                Product::whereKey($this->pizza->id)->update(['selling_price' => 0]);

                return $this->verifiedPayment();
            },
            'api.paystack.co/refund' => Http::response(['status' => true, 'message' => 'Refund processed'], 200),
        ]);

        $this->assertRefundedOnceAndResubmitRefused('SF-ASK-1');
    }

    public function test_a_product_repriced_to_zero_before_a_paid_order_is_submitted_is_refunded(): void
    {
        $this->paystackIntent('SF-ASK-2');
        $this->pizza->update(['selling_price' => 0]);
        Http::fake([
            'api.paystack.co/transaction/verify/*' => $this->verifiedPayment(),
            'api.paystack.co/refund' => Http::response(['status' => true, 'message' => 'Refund processed'], 200),
        ]);

        $this->assertRefundedOnceAndResubmitRefused('SF-ASK-2');
    }

    public function test_a_product_loaded_without_its_price_is_refused_as_price_on_request(): void
    {
        $withoutPrice = Product::whereKey($this->pizza->id)->get(['id', 'track_stock', 'is_available'])->keyBy('id');

        $refusal = app(\App\Services\Storefront\StorefrontCheckoutService::class)->checkAvailability(
            $this->store,
            [['line_key' => 'line-0', 'product_id' => $this->pizza->id, 'quantity' => 1]],
            [$this->pizza->id => 'Pepperoni pizza'],
            $withoutPrice,
        );

        $this->assertSame(422, $refusal?->getStatusCode());
        $this->assertSame(['message' => 'Ask the store for the price of Pepperoni pizza.'], $refusal->getData(true));
    }
}
