<?php

namespace Tests\Feature;

use App\Models\Product;
use App\Models\StockBatch;
use App\Models\Store;
use App\Models\SystemConfig;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class StorefrontSubdomainPaymentReturnTest extends TestCase
{
    use RefreshDatabase;
    use \Tests\Concerns\BuildsStorefrontPlans;

    private Store $store;

    private Product $product;

    protected function setUp(): void
    {
        parent::setUp();
        $this->grantEveryStorefrontEntitlementToEveryPlan();
        config(['payment.paystack.secret_key' => 'sk_test_fake', 'app.frontend_url' => 'https://dumosrx.com']);
        SystemConfig::setVal('subscription_plans', ['tiers' => ['free' => ['features' => ['store_url' => true]]]]);

        $owner = User::create([
            'first_name' => 'Koscent', 'last_name' => 'Owner',
            'email' => 'koscent-owner@dumosrx.com', 'password' => bcrypt('password'), 'role' => 'store_owner',
        ]);
        $this->store = Store::create([
            'user_id' => $owner->id, 'name' => 'Koscent', 'store_slug' => 'koscent',
            'device_id' => 'WEB-KOS', 'currency' => 'NGN', 'online_store_enabled' => true,
        ]);
        DB::table('stores')->where('id', $this->store->id)->update(['paystack_subaccount_code' => 'ACCT_koscent']);
        $this->product = Product::create([
            'name' => 'Panadol', 'selling_price' => 250, 'is_active' => true, 'show_online' => true,
            'user_id' => $owner->id, 'store_id' => $this->store->id,
        ]);
        StockBatch::create([
            'product_id' => $this->product->id, 'user_id' => $owner->id,
            'batch_number' => 'B-1', 'quantity' => 10, 'cost_price' => 100, 'expiry_date' => now()->addYear(),
        ]);

        Http::fake(['api.paystack.co/transaction/initialize' => fn () => Http::response([
            'status' => true,
            'data' => ['reference' => uniqid('REF-'), 'authorization_url' => 'https://checkout.paystack.com/x'],
        ], 200)]);
        $this->withoutMiddleware([\Illuminate\Routing\Middleware\ThrottleRequests::class]);
    }

    private function callbackFor(?string $origin): string
    {
        $headers = $origin === null ? [] : ['Origin' => $origin];
        $this->postJson('/api/v1/storefront/koscent/checkout/initialize', [
            'customer_email' => 'ada@example.com',
            'items' => [['product_id' => $this->product->id, 'quantity' => 1]],
        ], $headers)->assertOk();

        return Http::recorded()->last()[0]['callback_url'];
    }

    public function test_a_checkout_started_on_the_stores_own_subdomain_returns_to_that_subdomain(): void
    {
        $this->assertSame('https://koscent.dumosrx.com/checkout', $this->callbackFor('https://koscent.dumosrx.com'));
    }

    public function test_a_checkout_started_on_the_apex_keeps_the_apex_return(): void
    {
        $this->assertSame('https://dumosrx.com/s/koscent/checkout', $this->callbackFor('https://dumosrx.com'));
        $this->assertSame('https://dumosrx.com/s/koscent/checkout', $this->callbackFor(null));
    }

    public function test_any_other_origin_falls_back_to_the_apex_and_is_never_echoed(): void
    {
        foreach ([
            'https://other-store.dumosrx.com',
            'http://koscent.dumosrx.com',
            'https://koscent.dumosrx.com.evil.com',
            'https://evilkoscent.dumosrx.com',
            'https://koscent.dumosrx.com:8443',
            'https://KOSCENT.dumosrx.com',
            'https://evil.com',
            'null',
        ] as $origin) {
            $this->assertSame('https://dumosrx.com/s/koscent/checkout', $this->callbackFor($origin), $origin);
        }
    }

    public function test_a_store_holding_a_reserved_slug_is_never_sent_to_that_service_subdomain(): void
    {
        DB::table('stores')->where('id', $this->store->id)->update(['store_slug' => 'app']);
        $this->postJson('/api/v1/storefront/app/checkout/initialize', [
            'customer_email' => 'ada@example.com',
            'items' => [['product_id' => $this->product->id, 'quantity' => 1]],
        ], ['Origin' => 'https://app.dumosrx.com'])->assertOk();

        Http::assertSent(fn ($request) => $request['callback_url'] === 'https://dumosrx.com/s/app/checkout');
    }
}
