<?php

namespace Tests\Feature\OnlineOrders;

use App\Models\OnlineOrder;
use App\Models\OnlineOrderItem;
use App\Models\PermissionGroup;
use App\Models\Product;
use App\Models\StockBatch;
use App\Models\Store;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

abstract class OnlineOrderTestCase extends TestCase
{
    use RefreshDatabase;

    protected User $owner;

    protected Store $store;

    protected User $cashier;

    protected User $manager;

    protected Product $product;

    protected StockBatch $batch;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutMiddleware([
            \App\Http\Middleware\CheckAccountStatus::class,
            \App\Http\Middleware\CheckPermission::class,
            \App\Http\Middleware\CheckSubscription::class,
            \App\Http\Middleware\EnsureEmailIsVerified::class,
            \Illuminate\Routing\Middleware\ThrottleRequests::class,
        ]);

        $this->owner = $this->user('owner', 'store_owner');
        $this->store = Store::create(['user_id' => $this->owner->id, 'name' => 'Front', 'store_slug' => 'front-'.Str::random(6), 'device_id' => 'WEB-'.Str::random(6)]);
        $this->cashier = $this->user('cashier', 'sales_staff', $this->store->id, ['process_sales']);
        $this->manager = $this->user('manager', 'manager', $this->store->id, ['process_sales', 'manage_online_store', 'void_refund_sales']);

        $this->product = Product::create(['user_id' => $this->owner->id, 'store_id' => $this->store->id, 'name' => 'Paracetamol', 'selling_price' => 500]);
        $this->batch = StockBatch::create(['product_id' => $this->product->id, 'store_id' => $this->store->id, 'batch_number' => 'B1', 'quantity' => 10, 'cost_price' => 200, 'expiry_date' => now()->addYear()->toDateString()]);
    }

    protected function user(string $name, string $role, ?string $storeId = null, ?array $groupPermissions = null): User
    {
        $groupId = null;
        if ($groupPermissions !== null) {
            $groupId = PermissionGroup::create(['store_id' => $storeId, 'name' => $name, 'based_on_role' => $role, 'permissions' => $groupPermissions])->id;
        }

        return User::create([
            'first_name' => ucfirst($name), 'last_name' => 'Test',
            'email' => $name.'-'.Str::random(6).'@dumosrx.com', 'password' => bcrypt('password'),
            'role' => $role, 'store_id' => $storeId, 'permission_group_id' => $groupId,
        ]);
    }

    protected function order(array $overrides = [], int $quantity = 2): OnlineOrder
    {
        $order = OnlineOrder::create(array_merge([
            'store_id' => $this->store->id,
            'customer_name' => 'Jane Doe',
            'customer_phone' => '08000000000',
            'total_amount' => 500 * $quantity,
            'payment_method' => 'in_store',
            'payment_status' => 'pending',
            'order_status' => 'pending',
        ], $overrides));
        OnlineOrderItem::create(['online_order_id' => $order->id, 'product_id' => $this->product->id, 'quantity' => $quantity, 'unit_price' => 500, 'subtotal' => 500 * $quantity]);

        return $order;
    }

    protected function till(User $user, string $device = 'DRX-A', string $label = 'Front till', ?string $version = '0.0.43'): array
    {
        return array_filter([
            'X-Store-Id' => $this->store->id,
            'X-Device-Id' => $device,
            'X-Device-Label' => $label,
            'X-App-Version' => $version,
            'X-Acting-User-Id' => $user->id,
        ]);
    }

    protected function claim(OnlineOrder $order, ?User $as = null, string $device = 'DRX-A', string $label = 'Front till'): TestResponse
    {
        return $this->flushHeaders()->actingAs($this->owner)->withHeaders($this->till($as ?? $this->cashier, $device, $label))
            ->postJson("/api/v1/app/online-orders/{$order->id}/claim");
    }

    protected function act(string $path, array $body = [], ?User $as = null, string $device = 'DRX-A', ?string $version = '0.0.43'): TestResponse
    {
        return $this->flushHeaders()->actingAs($this->owner)->withHeaders($this->till($as ?? $this->cashier, $device, 'Front till', $version))
            ->postJson('/api/v1/app/online-orders/'.$path, $body);
    }

    protected function snapshot(OnlineOrder $order, array $overrides = []): array
    {
        $order->refresh();
        $saleId = $order->fulfilment_sale_id;
        $itemId = (string) Str::uuid();
        $quantity = (int) $order->items()->first()->quantity;

        return array_replace_recursive([
            'schema_version' => 1,
            'app_version' => '0.0.43',
            'order_id' => $order->id,
            'planned_at' => now()->toIso8601String(),
            'sale' => [
                'id' => $saleId, 'transaction_number' => "ONL-{$order->id}", 'store_id' => $this->store->id,
                'user_id' => $this->cashier->id, 'subtotal' => (float) $order->total_amount, 'total_amount' => (float) $order->total_amount,
                'amount_paid' => (float) $order->total_amount, 'change_given' => 0, 'payment_method' => 'in_store', 'payment_status' => 'completed',
                'created_at' => now()->toIso8601String(),
            ],
            'sale_items' => [[
                'id' => $itemId, 'sale_id' => $saleId, 'product_id' => $this->product->id, 'quantity' => $quantity,
                'unit_price' => 500, 'total_price' => 500 * $quantity, 'cost_price' => 200, 'stock_batch_id' => $this->batch->id,
                'created_at' => now()->toIso8601String(),
            ]],
            'sale_item_batches' => [['id' => (string) Str::uuid(), 'sale_item_id' => $itemId, 'stock_batch_id' => $this->batch->id, 'quantity' => $quantity, 'created_at' => now()->toIso8601String()]],
            'stock_movements' => [[
                'id' => (string) Str::uuid(), 'stock_batch_id' => $this->batch->id, 'product_id' => $this->product->id, 'movement_type' => 'sale',
                'quantity' => -$quantity, 'reference_id' => $saleId, 'reference_type' => 'sale', 'store_id' => $this->store->id, 'performed_by' => $this->cashier->id,
                'created_at' => now()->toIso8601String(),
            ]],
            'sale_services' => [],
            'stock_batches' => [],
        ], $overrides);
    }
}
