<?php

namespace Tests\Feature;

use App\Models\OnlineOrderItem;
use App\Models\Product;
use App\Models\ProductAddon;
use App\Models\StockBatch;
use App\Models\Store;
use App\Models\StorefrontPaymentIntent;
use App\Models\SystemConfig;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Tests\Concerns\BuildsStorefrontPlans;
use Tests\TestCase;

class StorefrontAddonCheckoutTest extends TestCase
{
    use BuildsStorefrontPlans;
    use RefreshDatabase;

    private const PAYSTACK_SECRET = 'sk_test_addons_checkout';

    private User $owner;

    private Store $store;

    private Product $pizza;

    protected function setUp(): void
    {
        parent::setUp();

        $this->grantEveryStorefrontEntitlementToEveryPlan();
        config(['payment.paystack.secret_key' => self::PAYSTACK_SECRET]);
        Mail::fake();
        Http::preventStrayRequests();

        SystemConfig::setVal('subscription_plans', [
            'tiers' => [
                'pro' => ['features' => ['store_url' => true, 'cloud_sync' => true], 'limits' => ['stores' => -1]],
            ],
        ]);

        [$this->owner, $this->store] = $this->storefrontOwner('pizzeria-addons', 'pro', [
            'store_type' => 'restaurant',
            'currency' => 'NGN',
            'paystack_subaccount_code' => 'ACCT_addons',
        ]);
        $this->storefrontRow($this->owner, $this->store)->forceFill(['owner_opted_in_at' => now()])->save();

        $this->pizza = $this->product('Chicken Pizza', [
            'track_stock' => false,
            'strength' => 'Large',
            'selling_price' => 4500,
        ]);

        $this->withoutMiddleware([\Illuminate\Routing\Middleware\ThrottleRequests::class]);
    }

    private function product(string $name, array $attributes = []): Product
    {
        return Product::create([
            'user_id' => $this->owner->id,
            'store_id' => $this->store->id,
            'name' => $name,
            'selling_price' => 1000,
            'is_active' => true,
            'show_online' => true,
            'is_controlled' => false,
            'is_available' => true,
            'track_stock' => false,
            '_version' => 1,
            ...$attributes,
        ]);
    }

    private function stock(Product $product, int $quantity): void
    {
        StockBatch::create([
            'product_id' => $product->id,
            'user_id' => $this->owner->id,
            'store_id' => $this->store->id,
            'batch_number' => 'B-'.$product->id,
            'quantity' => $quantity,
            'cost_price' => 50,
            'expiry_date' => now()->addYear(),
        ]);
    }

    private function linkAddon(Product $parent, Product $addon, ?float $override = null, int $sortOrder = 0, array $extra = []): ProductAddon
    {
        return ProductAddon::create([
            'store_id' => $parent->store_id,
            'parent_product_id' => $parent->id,
            'addon_product_id' => $addon->id,
            'price_override' => $override !== null ? number_format($override, 2, '.', '') : null,
            'sort_order' => $sortOrder,
            '_version' => 1,
            '_synced' => false,
            '_deleted' => false,
            ...$extra,
        ]);
    }

    public function test_catalog_and_landing_expose_active_addons_ordered_and_filter_inactive_links(): void
    {
        $garlic = $this->product('Garlic Sauce', ['is_addon' => true, 'show_online' => false, 'selling_price' => 300, 'strength' => '50ml']);
        $cheese = $this->product('Extra Cheese', ['is_addon' => true, 'show_online' => false, 'selling_price' => 700]);
        $drink = $this->product('Coke Can', ['is_addon' => true, 'show_online' => false, 'track_stock' => true, 'selling_price' => 500]);
        $soldOutSauce = $this->product('Truffle Drizzle', ['is_addon' => true, 'is_available' => false, 'selling_price' => 800]);
        $trashedAddon = $this->product('Old Pepper', ['is_addon' => true, 'selling_price' => 200]);
        $notAddonAnymore = $this->product('Side Salad', ['is_addon' => false, 'selling_price' => 900]);

        $otherOwner = User::create([
            'first_name' => 'Other', 'last_name' => 'Owner',
            'email' => 'other-storefront@dumosrx.com', 'password' => bcrypt('password'), 'role' => 'store_owner',
        ]);
        $otherStore = Store::create([
            'user_id' => $otherOwner->id, 'name' => 'Other', 'store_slug' => 'other-addons',
            'store_type' => 'restaurant', 'device_id' => 'DEV-OTHER', 'online_store_enabled' => true,
        ]);
        $foreignAddon = Product::create([
            'user_id' => $otherOwner->id, 'store_id' => $otherStore->id, 'name' => 'Foreign Dip',
            'selling_price' => 400, 'is_active' => true, 'is_addon' => true, 'track_stock' => false,
        ]);

        $this->linkAddon($this->pizza, $cheese, 500.0, 1);
        $this->linkAddon($this->pizza, $garlic, null, 0);
        $this->linkAddon($this->pizza, $drink, null, 2);
        $this->linkAddon($this->pizza, $soldOutSauce, null, 3);
        $this->linkAddon($this->pizza, $trashedAddon, null, 4, ['_deleted' => true, 'deleted_at' => now()]);
        $this->linkAddon($this->pizza, $notAddonAnymore, null, 5);
        $this->linkAddon($this->pizza, $foreignAddon, null, 6);

        foreach (['/api/v1/storefront/pizzeria-addons', '/api/v1/storefront/pizzeria-addons/products'] as $url) {
            $res = $this->getJson($url)->assertOk();
            $products = $url === '/api/v1/storefront/pizzeria-addons' ? $res->json('products') : $res->json('data');
            $pizzaPayload = collect($products)->firstWhere('id', $this->pizza->id);

            $this->assertNotNull($pizzaPayload);
            $addons = $pizzaPayload['addons'] ?? [];
            $this->assertCount(4, $addons);

            $this->assertSame([$garlic->id, $cheese->id, $drink->id, $soldOutSauce->id], array_column($addons, 'id'));
            $this->assertSame('50ml', $addons[0]['strength']);
            $this->assertEquals(300.0, (float) $addons[0]['selling_price']);
            $this->assertEquals(300.0, (float) $addons[0]['effective_price']);
            $this->assertTrue($addons[0]['is_available']);
            $this->assertTrue($addons[0]['in_stock']);
            $this->assertFalse($addons[0]['track_stock']);

            // Override takes precedence on effective_price.
            $this->assertEquals(700.0, (float) $addons[1]['selling_price']);
            $this->assertEquals(500.0, (float) $addons[1]['effective_price']);

            // Tracked zero-stock add-on reports in_stock = false.
            $this->assertTrue($addons[2]['track_stock']);
            $this->assertTrue($addons[2]['is_available']);
            $this->assertFalse($addons[2]['in_stock']);

            // Business unavailable add-on reports is_available = false, in_stock = false.
            $this->assertFalse($addons[3]['is_available']);
            $this->assertFalse($addons[3]['in_stock']);
        }
    }

    public function test_checkout_rejects_standalone_addons_unlinked_duplicates_and_unavailable_addons(): void
    {
        $cheese = $this->product('Extra Cheese', ['is_addon' => true, 'show_online' => false, 'selling_price' => 500]);
        $unlinkedDip = $this->product('Secret Dip', ['is_addon' => true, 'show_online' => false, 'selling_price' => 400]);
        $soldOutSauce = $this->product('Unavailable Sauce', ['is_addon' => true, 'is_available' => false, 'selling_price' => 300]);

        $this->linkAddon($this->pizza, $cheese, 500.0, 0);
        $this->linkAddon($this->pizza, $soldOutSauce, null, 1);

        $base = ['customer_name' => 'Ada', 'customer_phone' => '08000000000', 'payment_method' => 'in_store'];

        // Ordering an add-on standalone at the root fails with 422.
        $this->postJson('/api/v1/storefront/pizzeria-addons/checkout', [
            ...$base,
            'items' => [['product_id' => $cheese->id, 'quantity' => 1]],
        ])->assertStatus(422);

        // Selecting an unlinked add-on fails with 422.
        $this->postJson('/api/v1/storefront/pizzeria-addons/checkout', [
            ...$base,
            'items' => [[
                'product_id' => $this->pizza->id,
                'quantity' => 1,
                'addons' => [['product_id' => $unlinkedDip->id, 'per_unit_quantity' => 1]],
            ]],
        ])->assertStatus(422);

        // Duplicate add-on within the same parent item fails with 422.
        $this->postJson('/api/v1/storefront/pizzeria-addons/checkout', [
            ...$base,
            'items' => [[
                'product_id' => $this->pizza->id,
                'quantity' => 1,
                'addons' => [
                    ['product_id' => $cheese->id, 'per_unit_quantity' => 1],
                    ['product_id' => $cheese->id, 'per_unit_quantity' => 2],
                ],
            ]],
        ])->assertStatus(422);

        // Selecting an unavailable add-on fails with 422.
        $this->postJson('/api/v1/storefront/pizzeria-addons/checkout', [
            ...$base,
            'items' => [[
                'product_id' => $this->pizza->id,
                'quantity' => 1,
                'addons' => [['product_id' => $soldOutSauce->id, 'per_unit_quantity' => 1]],
            ]],
        ])->assertStatus(422);
    }

    public function test_checkout_prices_per_unit_addons_server_side_and_persists_parent_line_id(): void
    {
        $cheese = $this->product('Extra Cheese', ['is_addon' => true, 'show_online' => false, 'selling_price' => 700]);
        $garlic = $this->product('Garlic Sauce', ['is_addon' => true, 'show_online' => false, 'selling_price' => 300]);

        $this->linkAddon($this->pizza, $cheese, 500.0, 0);
        $this->linkAddon($this->pizza, $garlic, null, 1);

        $response = $this->postJson('/api/v1/storefront/pizzeria-addons/checkout', [
            'customer_name' => 'Ada',
            'customer_phone' => '08000000000',
            'payment_method' => 'in_store',
            'items' => [
                [
                    'product_id' => $this->pizza->id,
                    'quantity' => 2,
                    'addons' => [
                        ['product_id' => $cheese->id, 'per_unit_quantity' => 2],
                        ['product_id' => $garlic->id, 'per_unit_quantity' => 1],
                    ],
                ],
                [
                    'product_id' => $this->pizza->id,
                    'quantity' => 1,
                    'addons' => [
                        ['product_id' => $cheese->id, 'per_unit_quantity' => 1],
                    ],
                ],
            ],
        ]);

        $response->assertCreated();
        // (4500*2 + 500*4 + 300*2) + (4500*1 + 500*1) = 11600 + 5000 = 16600
        $response->assertJsonPath('order.total_amount', '16600.00');

        $orderId = $response->json('order.id');
        $rootLines = OnlineOrderItem::where('online_order_id', $orderId)->whereNull('parent_line_id')->orderByDesc('quantity')->get();
        $this->assertCount(2, $rootLines);

        $firstRoot = $rootLines[0];
        $secondRoot = $rootLines[1];
        $this->assertSame(2, (int) $firstRoot->quantity);
        $this->assertSame(1, (int) $secondRoot->quantity);

        $firstChildren = OnlineOrderItem::where('parent_line_id', $firstRoot->id)->get()->keyBy('product_id');
        $this->assertCount(2, $firstChildren);
        $this->assertSame(4, (int) $firstChildren[$cheese->id]->quantity);
        $this->assertSame('500.00', $firstChildren[$cheese->id]->unit_price);
        $this->assertSame('2000.00', $firstChildren[$cheese->id]->subtotal);
        $this->assertSame(2, (int) $firstChildren[$garlic->id]->quantity);
        $this->assertSame('300.00', $firstChildren[$garlic->id]->unit_price);
        $this->assertSame('600.00', $firstChildren[$garlic->id]->subtotal);

        $secondChildren = OnlineOrderItem::where('parent_line_id', $secondRoot->id)->get()->keyBy('product_id');
        $this->assertCount(1, $secondChildren);
        $this->assertSame(1, (int) $secondChildren[$cheese->id]->quantity);
        $this->assertSame('500.00', $secondChildren[$cheese->id]->subtotal);
    }

    public function test_checkout_aggregates_shared_addon_stock_across_cart_lines(): void
    {
        $drink = $this->product('Bottled Water', ['is_addon' => true, 'show_online' => false, 'track_stock' => true, 'selling_price' => 300]);
        $this->stock($drink, 3);
        $this->linkAddon($this->pizza, $drink, null, 0);

        $base = ['customer_name' => 'Ada', 'customer_phone' => '08000000000', 'payment_method' => 'in_store'];

        // Line 1 requests 2, line 2 requests 2 -> total 4 > 3 on hand.
        $this->postJson('/api/v1/storefront/pizzeria-addons/checkout', [
            ...$base,
            'items' => [
                ['product_id' => $this->pizza->id, 'quantity' => 2, 'addons' => [['product_id' => $drink->id, 'per_unit_quantity' => 1]]],
                ['product_id' => $this->pizza->id, 'quantity' => 1, 'addons' => [['product_id' => $drink->id, 'per_unit_quantity' => 2]]],
            ],
        ])->assertStatus(422);

        // Fitting cleanly within stock (2 + 1 = 3 <= 3) succeeds.
        $this->postJson('/api/v1/storefront/pizzeria-addons/checkout', [
            ...$base,
            'items' => [
                ['product_id' => $this->pizza->id, 'quantity' => 2, 'addons' => [['product_id' => $drink->id, 'per_unit_quantity' => 1]]],
                ['product_id' => $this->pizza->id, 'quantity' => 1, 'addons' => [['product_id' => $drink->id, 'per_unit_quantity' => 1]]],
            ],
        ])->assertCreated();
    }

    public function test_paystack_initialize_verify_and_refund_match_multi_instance_addon_cart_fingerprints(): void
    {
        $cheese = $this->product('Extra Cheese', ['is_addon' => true, 'show_online' => false, 'selling_price' => 500]);
        $burger = $this->product('Burger', ['track_stock' => false, 'selling_price' => 3000]);
        $this->linkAddon($this->pizza, $cheese, 500.0, 0);
        $this->linkAddon($burger, $cheese, 500.0, 0);

        Http::fake([
            'https://api.paystack.co/transaction/initialize' => Http::response([
                'status' => true,
                'data' => ['authorization_url' => 'https://paystack.test/pay', 'reference' => 'SF-ADDON-1'],
            ], 200),
            'https://api.paystack.co/transaction/verify/SF-ADDON-1' => Http::response([
                'status' => true,
                'data' => ['status' => 'success', 'amount' => 1600000, 'currency' => 'NGN'],
            ], 200),
            'https://api.paystack.co/refund' => Http::response([
                'status' => true,
                'data' => ['status' => 'processed'],
            ], 200),
        ]);

        $rawItems = [
            ['product_id' => $this->pizza->id, 'quantity' => 2, 'addons' => [['product_id' => $cheese->id, 'per_unit_quantity' => 2]]],
            ['product_id' => $this->pizza->id, 'quantity' => 1, 'addons' => [['product_id' => $cheese->id, 'per_unit_quantity' => 1]]],
        ];

        $initRes = $this->postJson('/api/v1/storefront/pizzeria-addons/checkout/initialize', [
            'customer_email' => 'buyer@example.com',
            'items' => $rawItems,
        ])->assertOk();

        $initRes->assertJsonPath('transaction_reference', 'SF-ADDON-1');
        $this->assertEquals(16000.0, (float) $initRes->json('amount'));

        $intent = StorefrontPaymentIntent::where('reference', 'SF-ADDON-1')->firstOrFail();
        $this->assertSame(
            StorefrontPaymentIntent::cartFingerprint($rawItems),
            StorefrontPaymentIntent::cartFingerprint($intent->items),
        );

        // Moving the same add-on quantity onto a different parent product changes the fingerprint.
        $swappedItems = [
            ['product_id' => $this->pizza->id, 'quantity' => 3],
            ['product_id' => $burger->id, 'quantity' => 1, 'addons' => [['product_id' => $cheese->id, 'per_unit_quantity' => 5]]],
        ];
        $this->assertNotSame(
            StorefrontPaymentIntent::cartFingerprint($rawItems),
            StorefrontPaymentIntent::cartFingerprint($swappedItems),
        );

        // Make add-on unavailable after payment to verify refundUnfulfillableCheckout matches raw vs stored items.
        $cheese->update(['is_available' => false]);

        $refundRes = $this->postJson('/api/v1/storefront/pizzeria-addons/checkout', [
            'customer_name' => 'Ada',
            'customer_phone' => '08000000000',
            'customer_email' => 'buyer@example.com',
            'payment_method' => 'paystack',
            'paystack_reference' => 'SF-ADDON-1',
            'items' => $rawItems,
        ])->assertStatus(422);

        $refundRes->assertJsonPath('refunded', true);
        $this->assertSame('refunded', $intent->fresh()->status);

        // Fresh intent that stays available completes cleanly and links child order items.
        $cheese->update(['is_available' => true]);
        StorefrontPaymentIntent::create([
            'store_id' => $this->store->id,
            'reference' => 'SF-ADDON-2',
            'provider' => 'paystack',
            'amount' => 16000,
            'currency' => 'NGN',
            'status' => 'pending',
            'customer_email' => 'buyer@example.com',
            'items' => $intent->items,
        ]);
        Http::fake([
            'https://api.paystack.co/transaction/verify/SF-ADDON-2' => Http::response([
                'status' => true,
                'data' => ['status' => 'success', 'amount' => 1600000, 'currency' => 'NGN'],
            ], 200),
        ]);

        $okRes = $this->postJson('/api/v1/storefront/pizzeria-addons/checkout', [
            'customer_name' => 'Ada',
            'customer_phone' => '08000000000',
            'customer_email' => 'buyer@example.com',
            'payment_method' => 'paystack',
            'paystack_reference' => 'SF-ADDON-2',
            'items' => $rawItems,
        ])->assertCreated();

        $this->assertSame('paid', $okRes->json('order.payment_status'));
        $this->assertCount(4, OnlineOrderItem::where('online_order_id', $okRes->json('order.id'))->get());
    }

    public function test_inactive_is_active_flag_does_not_hide_restaurant_addons_from_catalog_or_checkout(): void
    {
        $garlic = $this->product('Garlic Dip', ['is_addon' => true, 'is_active' => false, 'is_available' => true, 'show_online' => false, 'selling_price' => 300]);
        $this->linkAddon($this->pizza, $garlic, null, 0);

        $products = $this->getJson('/api/v1/storefront/pizzeria-addons/products')->assertOk()->json('data');
        $pizzaPayload = collect($products)->firstWhere('id', $this->pizza->id);
        $this->assertSame([$garlic->id], array_column($pizzaPayload['addons'] ?? [], 'id'));

        $this->postJson('/api/v1/storefront/pizzeria-addons/checkout', [
            'customer_name' => 'Ada',
            'customer_phone' => '08000000000',
            'customer_email' => 'ada@example.com',
            'payment_method' => 'in_store',
            'items' => [
                ['product_id' => $this->pizza->id, 'quantity' => 1, 'addons' => [['product_id' => $garlic->id, 'per_unit_quantity' => 1]]],
            ],
        ])->assertCreated();
    }

    public function test_paystack_checkout_accepts_binary_float_decimal_addon_totals(): void
    {
        $this->pizza->update(['selling_price' => 1.10]);
        $sauce = $this->product('Herb Drizzle', ['is_addon' => true, 'show_online' => false, 'selling_price' => 2.20, 'strength' => '30ml']);
        $this->linkAddon($this->pizza, $sauce, null, 0);

        Http::fake([
            'https://api.paystack.co/transaction/initialize' => Http::response([
                'status' => true,
                'data' => ['authorization_url' => 'https://paystack.test/pay', 'reference' => 'SF-FLOAT-1'],
            ], 200),
            'https://api.paystack.co/transaction/verify/SF-FLOAT-1' => Http::response([
                'status' => true,
                'data' => ['status' => 'success', 'amount' => 330, 'currency' => 'NGN'],
            ], 200),
        ]);

        $rawItems = [
            ['product_id' => $this->pizza->id, 'quantity' => 1, 'addons' => [['product_id' => $sauce->id, 'per_unit_quantity' => 1]]],
        ];

        $initRes = $this->postJson('/api/v1/storefront/pizzeria-addons/checkout/initialize', [
            'customer_email' => 'buyer@example.com',
            'items' => $rawItems,
        ])->assertOk();
        $this->assertEquals(3.3, (float) $initRes->json('amount'));

        $okRes = $this->postJson('/api/v1/storefront/pizzeria-addons/checkout', [
            'customer_name' => 'Ada',
            'customer_phone' => '08000000000',
            'customer_email' => 'buyer@example.com',
            'payment_method' => 'paystack',
            'paystack_reference' => 'SF-FLOAT-1',
            'items' => $rawItems,
        ])->assertCreated();

        $order = \App\Models\OnlineOrder::with('items.product')->findOrFail($okRes->json('order.id'));
        $html = view('emails.storefront._order_summary', [
            'order' => $order,
            'store' => $this->store,
            'currency' => $order->currency ?: ($this->store->currency ?? 'USD'),
        ])->render();
        $this->assertStringContainsString('Large', $html);
        $this->assertStringContainsString('30ml', $html);
    }
}
