<?php

namespace Tests\Feature;

use App\Mail\OnlineOrderConfirmationMail;
use App\Models\OnlineOrder;
use App\Models\OnlineOrderItem;
use App\Models\Product;
use App\Models\Sale;
use App\Models\Service;
use App\Models\Store;
use App\Models\SystemConfig;
use App\Models\User;
use App\Services\Web\RecentTransactionLines;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\Concerns\BuildsStorefrontPlans;
use Tests\TestCase;

class OnlineOrderAddonsTest extends TestCase
{
    use BuildsStorefrontPlans;
    use RefreshDatabase;

    private User $owner;

    private Store $store;

    protected function setUp(): void
    {
        parent::setUp();

        $this->grantEveryStorefrontEntitlementToEveryPlan();
        SystemConfig::setVal('subscription_plans', [
            'tiers' => [
                'pro' => ['features' => ['store_url' => true, 'cloud_sync' => true], 'limits' => ['stores' => -1]],
            ],
        ]);

        [$this->owner, $this->store] = $this->storefrontOwner('bistro-track', 'pro', [
            'store_type' => 'restaurant',
            'currency' => 'NGN',
        ]);
        $storefront = $this->storefrontRow($this->owner, $this->store, ['show_services' => true]);
        $storefront->forceFill(['owner_opted_in_at' => now()])->save();

        $this->withoutMiddleware([\Illuminate\Routing\Middleware\ThrottleRequests::class]);
    }

    private function product(string $name, array $extra = []): Product
    {
        return Product::create([
            'user_id' => $this->owner->id,
            'store_id' => $this->store->id,
            'name' => $name,
            'selling_price' => 1500,
            'is_active' => true,
            'show_online' => true,
            'track_stock' => false,
            'is_available' => true,
            '_version' => 1,
            ...$extra,
        ]);
    }

    public function test_track_order_exposes_id_and_parent_line_id_with_children_nested_under_parent(): void
    {
        $pizza = $this->product('Chicken Pizza', ['strength' => 'Large', 'selling_price' => 4500]);
        $cheese = $this->product('Extra Cheese', ['is_addon' => true, 'show_online' => false, 'selling_price' => 500]);
        $bread = $this->product('Garlic Bread', ['selling_price' => 1200]);
        $delivery = Service::create([
            'store_id' => $this->store->id,
            'user_id' => $this->owner->id,
            'name' => 'Express Packaging',
            'price' => 400,
            'is_active' => true,
        ]);

        $order = OnlineOrder::create([
            'store_id' => $this->store->id,
            'customer_name' => 'Ada Lovelace',
            'customer_phone' => '08000000000',
            'total_amount' => 7600,
            'payment_method' => 'in_store',
            'payment_status' => 'pending',
            'order_status' => 'pending',
        ]);

        $pizzaLine = OnlineOrderItem::create([
            'online_order_id' => $order->id,
            'product_id' => $pizza->id,
            'quantity' => 1,
            'unit_price' => 4500,
            'subtotal' => 4500,
        ]);
        $breadLine = OnlineOrderItem::create([
            'online_order_id' => $order->id,
            'product_id' => $bread->id,
            'quantity' => 1,
            'unit_price' => 1200,
            'subtotal' => 1200,
        ]);
        // Create the add-on line after breadLine so unordered retrieval would misplace it under Garlic Bread.
        $cheeseLine = OnlineOrderItem::create([
            'online_order_id' => $order->id,
            'product_id' => $cheese->id,
            'parent_line_id' => $pizzaLine->id,
            'quantity' => 2,
            'unit_price' => 500,
            'subtotal' => 1000,
        ]);
        $serviceLine = OnlineOrderItem::create([
            'online_order_id' => $order->id,
            'service_id' => $delivery->id,
            'quantity' => 1,
            'unit_price' => 400,
            'subtotal' => 400,
        ]);

        $res = $this->getJson("/api/v1/storefront/bistro-track/orders/{$order->id}")->assertOk();
        $items = $res->json('order.items');

        $this->assertCount(4, $items);
        $this->assertSame([$pizzaLine->id, $cheeseLine->id, $breadLine->id, $serviceLine->id], array_column($items, 'id'));
        $this->assertNull($items[0]['parent_line_id']);
        $this->assertSame($pizzaLine->id, $items[1]['parent_line_id']);
        $this->assertNull($items[2]['parent_line_id']);
        $this->assertNull($items[3]['parent_line_id']);
        $this->assertFalse($items[1]['is_service']);
        $this->assertTrue($items[3]['is_service']);
    }

    public function test_confirmation_email_renders_indented_addon_sublines_under_their_parent_item(): void
    {
        $pizza = $this->product('Chicken Pizza', ['selling_price' => 4500]);
        $cheese = $this->product('Extra Cheese', ['is_addon' => true, 'selling_price' => 500]);
        $bread = $this->product('Garlic Bread', ['selling_price' => 1200]);

        $order = OnlineOrder::create([
            'store_id' => $this->store->id,
            'customer_name' => 'Ada Lovelace',
            'customer_phone' => '08000000000',
            'customer_email' => 'ada@example.com',
            'total_amount' => 6700,
            'payment_method' => 'in_store',
            'payment_status' => 'pending',
            'order_status' => 'pending',
        ]);

        $pizzaLine = OnlineOrderItem::create([
            'online_order_id' => $order->id,
            'product_id' => $pizza->id,
            'quantity' => 1,
            'unit_price' => 4500,
            'subtotal' => 4500,
        ]);
        OnlineOrderItem::create([
            'online_order_id' => $order->id,
            'product_id' => $bread->id,
            'quantity' => 1,
            'unit_price' => 1200,
            'subtotal' => 1200,
        ]);
        OnlineOrderItem::create([
            'online_order_id' => $order->id,
            'product_id' => $cheese->id,
            'parent_line_id' => $pizzaLine->id,
            'quantity' => 2,
            'unit_price' => 500,
            'subtotal' => 1000,
        ]);

        $order->load(['items.product', 'serviceItems.service']);
        $html = (new OnlineOrderConfirmationMail($order, $this->store, null, 'NGN'))->render();

        $pizzaPos = strpos($html, 'Chicken Pizza');
        $addonPos = strpos($html, '+ Extra Cheese');
        $breadPos = strpos($html, 'Garlic Bread');

        $this->assertNotFalse($pizzaPos);
        $this->assertNotFalse($addonPos);
        $this->assertNotFalse($breadPos);
        $this->assertGreaterThan($pizzaPos, $addonPos);
        $this->assertLessThan($breadPos, $addonPos);
        $this->assertStringContainsString('padding-left: 20px', $html);
    }

    public function test_recent_transaction_lines_orders_parents_before_children_and_prefers_product_name_snapshot(): void
    {
        $pizza = $this->product('Generic Pizza Catalog Name', ['selling_price' => 4500]);
        $cheese = $this->product('Generic Cheese Name', ['is_addon' => true, 'selling_price' => 500]);
        $legacySauce = $this->product('Garlic Dip', ['is_addon' => false, 'selling_price' => 300]);

        $sale = Sale::create([
            'cashier_id' => $this->owner->id,
            'store_id' => $this->store->id,
            'transaction_number' => 'TXN-ADDON-1',
            'subtotal' => 5800,
            'total_amount' => 5800,
            'amount_paid' => 5800,
            'payment_method' => 'cash',
            'payment_status' => 'completed',
            'transaction_date' => now(),
        ]);

        $pizzaLineId = (string) Str::uuid();
        $cheeseLineId = (string) Str::uuid();
        $legacyLineId = (string) Str::uuid();

        // Insert child row first with an earlier timestamp so only explicit parent/child ordering keeps pizza first.
        DB::table('sale_items')->insert([
            [
                'id' => $cheeseLineId,
                'sale_id' => $sale->id,
                'product_id' => $cheese->id,
                'product_name' => 'Snapshot Extra Cheese',
                'parent_line_id' => $pizzaLineId,
                'quantity' => 2,
                'unit_price' => 500,
                'total_price' => 1000,
                'created_at' => now()->subMinutes(3),
                'updated_at' => now()->subMinutes(3),
            ],
            [
                'id' => $pizzaLineId,
                'sale_id' => $sale->id,
                'product_id' => $pizza->id,
                'product_name' => 'Chicken Pizza – Large',
                'parent_line_id' => null,
                'quantity' => 1,
                'unit_price' => 4500,
                'total_price' => 4500,
                'created_at' => now()->subMinutes(2),
                'updated_at' => now()->subMinutes(2),
            ],
            [
                'id' => $legacyLineId,
                'sale_id' => $sale->id,
                'product_id' => $legacySauce->id,
                'product_name' => null,
                'parent_line_id' => null,
                'quantity' => 1,
                'unit_price' => 300,
                'total_price' => 300,
                'created_at' => now()->subMinute(),
                'updated_at' => now()->subMinute(),
            ],
        ]);

        $lines = RecentTransactionLines::forSale($sale->id);

        $this->assertCount(3, $lines);
        $this->assertSame([$pizzaLineId, $cheeseLineId, $legacyLineId], $lines->pluck('id')->all());
        $this->assertSame('Chicken Pizza – Large', $lines[0]->medicine_name);
        $this->assertSame('Snapshot Extra Cheese', $lines[1]->medicine_name);
        $this->assertSame('Garlic Dip', $lines[2]->medicine_name);
    }
}
