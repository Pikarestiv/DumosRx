<?php

namespace Tests\Feature\OnlineOrders;

use App\Models\Notification;
use App\Models\Sale;
use App\Models\StockBatch;
use App\Services\Storefront\StorefrontCheckoutService;
use Illuminate\Support\Carbon;

class StorefrontReservationTest extends OnlineOrderTestCase
{
    private function available(): float
    {
        return app(StorefrontCheckoutService::class)->availableQuantity($this->store, $this->product->id);
    }

    public function test_a_fulfilled_order_keeps_its_units_reserved_until_its_sale_reaches_the_cloud(): void
    {
        $order = $this->order([], 3);
        $this->assertSame(7.0, $this->available());

        $token = $this->claim($order)->json('claim_token');
        $this->act("{$order->id}/complete", ['claim_token' => $token, 'snapshot' => $this->snapshot($order)])->assertOk();
        $this->assertSame(7.0, $this->available());

        (new Sale)->forceFill(['id' => $order->refresh()->fulfilment_sale_id, 'transaction_number' => "ONL-{$order->id}", 'store_id' => $this->store->id, 'cashier_id' => $this->cashier->id, 'subtotal' => 1500, 'total_amount' => 1500, 'amount_paid' => 1500, 'payment_method' => 'in_store'])->save();
        $this->assertNotNull($order->refresh()->sale_recorded_at);
        $this->assertSame(10.0, $this->available());
    }

    public function test_an_unrecorded_fulfilment_stops_reserving_after_the_cutoff(): void
    {
        $order = $this->order([], 3);
        $this->flushHeaders()->actingAs($this->owner)->withHeaders(['X-Store-Id' => $this->store->id, 'X-Device-Id' => 'DRX-OLD'])
            ->postJson("/api/v1/app/online-orders/{$order->id}/fulfill", ['status' => 'fulfilled'])->assertOk();
        $this->assertSame(7.0, $this->available());

        $this->travel(25)->hours();
        $this->assertSame(10.0, $this->available());
    }

    public function test_a_legacy_fulfilment_before_the_migration_era_is_not_reserved(): void
    {
        $this->order(['order_status' => 'fulfilled'], 3);

        $this->assertSame(10.0, $this->available());
    }

    public function test_expired_and_inactive_batches_are_not_offered_online(): void
    {
        StockBatch::create(['product_id' => $this->product->id, 'store_id' => $this->store->id, 'batch_number' => 'OLD', 'quantity' => 4, 'cost_price' => 1, 'expiry_date' => now()->subDay()->toDateString()]);
        StockBatch::create(['product_id' => $this->product->id, 'store_id' => $this->store->id, 'batch_number' => 'TODAY', 'quantity' => 4, 'cost_price' => 1, 'expiry_date' => now()->toDateString()]);
        StockBatch::create(['product_id' => $this->product->id, 'store_id' => $this->store->id, 'batch_number' => 'OFF', 'quantity' => 4, 'cost_price' => 1, 'expiry_date' => now()->addMonth()->toDateString(), 'is_active' => false]);
        StockBatch::create(['product_id' => $this->product->id, 'store_id' => $this->store->id, 'batch_number' => 'NOEXP', 'quantity' => 1, 'cost_price' => 1, 'expiry_date' => null]);

        $this->assertSame(15.0, $this->available());
    }

    public function test_a_batch_is_offered_online_through_its_expiry_date_in_the_stores_own_timezone(): void
    {
        $this->batch->update(['quantity' => 0]);
        StockBatch::create(['product_id' => $this->product->id, 'store_id' => $this->store->id, 'batch_number' => 'LAST', 'quantity' => 4, 'cost_price' => 1, 'expiry_date' => '2026-12-30']);
        $this->store->update(['timezone' => 'America/New_York']);

        $this->travelTo(Carbon::parse('2026-12-31 04:30:00', 'UTC'));
        $this->assertSame(4.0, $this->available());

        $this->travelTo(Carbon::parse('2026-12-31 05:00:01', 'UTC'));
        $this->assertSame(0.0, $this->available());

        $this->store->update(['timezone' => 'Pacific/Auckland']);
        $this->travelTo(Carbon::parse('2026-12-29 11:00:01', 'UTC'));
        $this->assertSame(4.0, $this->available());
        $this->travelTo(Carbon::parse('2026-12-30 10:59:59', 'UTC'));
        $this->assertSame(4.0, $this->available());
        $this->travelTo(Carbon::parse('2026-12-30 11:00:01', 'UTC'));
        $this->assertSame(0.0, $this->available());
    }

    public function test_a_new_order_notification_carries_its_store_order_and_deep_link(): void
    {
        $order = $this->order();
        Notification::create(['user_id' => $this->cashier->id, 'title' => 'New Online Order', 'message' => "Order #{$order->id}", 'type' => 'online_order', 'store_id' => $this->store->id, 'online_order_id' => $order->id]);

        $alert = collect($this->flushHeaders()->actingAs($this->cashier)->getJson('/api/v1/alerts')->assertOk()->json())
            ->firstWhere('onlineOrderId', $order->id);

        $this->assertSame($this->store->id, $alert['storeId']);
        $this->assertSame("/pos?panel=online-orders&order={$order->id}", $alert['link']);
    }
}
