<?php

namespace Tests\Feature\OnlineOrders;

use App\Models\Notification;
use App\Models\OnlineOrder;
use App\Models\StockBatch;
use App\Models\Store;
use Illuminate\Support\Str;

class OnlineOrderCompleteTest extends OnlineOrderTestCase
{
    public function test_complete_fulfils_stores_the_snapshot_and_marks_every_store_users_notification_read(): void
    {
        $order = $this->order();
        foreach ([$this->owner, $this->cashier, $this->manager] as $u) {
            Notification::create(['user_id' => $u->id, 'title' => 'New Online Order', 'message' => 'x', 'type' => 'online_order', 'store_id' => $this->store->id, 'online_order_id' => $order->id]);
        }
        $token = $this->claim($order)->json('claim_token');
        $snapshot = $this->snapshot($order);

        $response = $this->act("{$order->id}/complete", ['claim_token' => $token, 'payment_confirmed' => true, 'snapshot' => $snapshot])->assertOk();

        $order->refresh();
        $this->assertSame('fulfilled', $order->order_status);
        $this->assertSame('paid', $order->payment_status);
        $this->assertSame($token, $order->fulfilled_claim_token);
        $this->assertSame('DRX-A', $order->fulfilled_device_id);
        $this->assertNull($order->claim_token);
        $this->assertSame($snapshot['stock_movements'][0]['id'], $order->fulfilment_snapshot['stock_movements'][0]['id']);
        $this->assertSame(hash('sha256', $token), $response->json('snapshot.claim_token_hash'));
        $this->assertSame(0, Notification::where('online_order_id', $order->id)->where('is_read', false)->count());
    }

    public function test_a_retry_after_a_lost_response_replays_even_after_the_lease_lapsed(): void
    {
        $order = $this->order();
        $token = $this->claim($order)->json('claim_token');
        $snapshot = $this->snapshot($order);
        $this->act("{$order->id}/complete", ['claim_token' => $token, 'snapshot' => $snapshot])->assertOk();
        $fulfilledAt = $order->refresh()->fulfilled_at;

        $this->travel(20)->minutes();
        $replay = $this->act("{$order->id}/complete", ['claim_token' => $token, 'snapshot' => $this->snapshot($order)])->assertOk();

        $replay->assertJsonPath('replayed', true);
        $this->assertSame($snapshot['sale_items'][0]['id'], $replay->json('snapshot.sale_items.0.id'));
        $this->assertTrue($fulfilledAt->equalTo($order->refresh()->fulfilled_at));
    }

    public function test_complete_refuses_when_an_older_tills_sale_for_the_order_reached_the_cloud_during_the_claim(): void
    {
        $order = $this->order();
        $token = $this->claim($order)->json('claim_token');
        $legacySaleId = (string) Str::uuid();
        (new \App\Models\Sale)->forceFill(['id' => $legacySaleId, 'transaction_number' => "ONL-{$order->id}", 'store_id' => $this->store->id, 'cashier_id' => $this->manager->id, 'subtotal' => 1000, 'total_amount' => 1000, 'amount_paid' => 1000, 'payment_method' => 'in_store'])->save();

        $this->act("{$order->id}/complete", ['claim_token' => $token, 'snapshot' => $this->snapshot($order)])
            ->assertStatus(409)->assertJsonPath('code', 'sale_exists');

        $order->refresh();
        $this->assertSame('pending', $order->order_status);
        $this->assertNull($order->fulfilment_snapshot);
        $this->assertNotSame($legacySaleId, $order->fulfilment_sale_id);
    }

    public function test_complete_check_order_not_pending_then_claim_lost_then_claim_expired(): void
    {
        $order = $this->order();
        $token = $this->claim($order)->json('claim_token');

        $this->act("{$order->id}/complete", ['claim_token' => 'not-the-token', 'snapshot' => $this->snapshot($order)])
            ->assertStatus(409)->assertJsonPath('code', 'claim_lost');

        $this->travel(301)->seconds();
        $this->act("{$order->id}/complete", ['claim_token' => $token, 'snapshot' => $this->snapshot($order)])
            ->assertStatus(409)->assertJsonPath('code', 'claim_expired');
        $this->assertSame('pending', $order->refresh()->order_status);

        $other = $this->claim($order, $this->manager, 'DRX-B')->json('claim_token');
        $this->act("{$order->id}/complete", ['claim_token' => $other, 'snapshot' => $this->snapshot($order)], $this->manager, 'DRX-B')->assertOk();
        $this->act("{$order->id}/complete", ['claim_token' => $token, 'snapshot' => $this->snapshot($order)])
            ->assertStatus(409)->assertJsonPath('code', 'not_pending');
    }

    /** @dataProvider invalidSnapshots */
    public function test_complete_refuses_a_snapshot_that_disagrees_with_the_order(callable $break): void
    {
        $order = $this->order();
        $token = $this->claim($order)->json('claim_token');
        $snapshot = $break($this->snapshot($order), $this);

        $this->act("{$order->id}/complete", ['claim_token' => $token, 'snapshot' => $snapshot])
            ->assertStatus(422)->assertJsonPath('code', 'invalid_snapshot');
        $order->refresh();
        $this->assertSame('pending', $order->order_status);
        $this->assertNull($order->fulfilment_snapshot);
    }

    public static function invalidSnapshots(): array
    {
        return [
            'wrong sale id' => [fn ($s) => array_replace_recursive($s, ['sale' => ['id' => (string) Str::uuid()]])],
            'wrong transaction number' => [fn ($s) => array_replace_recursive($s, ['sale' => ['transaction_number' => 'ONL-other']])],
            'wrong total' => [fn ($s) => array_replace_recursive($s, ['sale' => ['total_amount' => 999]])],
            'wrong unit price' => [fn ($s) => array_replace_recursive($s, ['sale_items' => [['unit_price' => 1, 'total_price' => 1000]]])],
            'wrong quantity' => [fn ($s) => array_replace_recursive($s, ['sale_items' => [['quantity' => 3]]])],
            'extra line' => [fn ($s) => array_merge($s, ['sale_items' => [...$s['sale_items'], array_merge($s['sale_items'][0], ['id' => 'x2'])]])],
            'foreign store row' => [fn ($s) => array_replace_recursive($s, ['stock_movements' => [['store_id' => (string) Str::uuid()]]])],
            'movement of another sale' => [fn ($s) => array_replace_recursive($s, ['stock_movements' => [['reference_id' => (string) Str::uuid()]]])],
            'row without id' => [fn ($s) => array_replace_recursive($s, ['sale_item_batches' => [['id' => '']]])],
            'unsupported version' => [fn ($s) => array_merge($s, ['schema_version' => 2])],
            'oversize' => [fn ($s) => array_merge($s, ['padding' => str_repeat('x', 262145)])],
        ];
    }

    public function test_complete_refuses_a_batch_belonging_to_another_store(): void
    {
        $order = $this->order();
        $token = $this->claim($order)->json('claim_token');
        $otherStore = Store::create(['user_id' => $this->owner->id, 'name' => 'Back', 'store_slug' => 'back-'.Str::random(5), 'device_id' => 'WEB-BACK']);
        $foreign = StockBatch::create(['product_id' => $this->product->id, 'store_id' => $otherStore->id, 'batch_number' => 'F', 'quantity' => 5, 'cost_price' => 1]);

        $snapshot = array_replace_recursive($this->snapshot($order), ['stock_movements' => [['stock_batch_id' => $foreign->id]]]);

        $this->act("{$order->id}/complete", ['claim_token' => $token, 'snapshot' => $snapshot])
            ->assertStatus(422)->assertJsonPath('message', 'The snapshot names stock from another store.');
    }

    public function test_complete_accepts_a_batch_the_cloud_has_not_received_yet_without_recomputing_cost(): void
    {
        $order = $this->order();
        $token = $this->claim($order)->json('claim_token');
        $unsynced = (string) Str::uuid();
        $snapshot = array_replace_recursive($this->snapshot($order), [
            'sale_items' => [['stock_batch_id' => $unsynced, 'cost_price' => 123.45]],
            'sale_item_batches' => [['stock_batch_id' => $unsynced]],
            'stock_movements' => [['stock_batch_id' => $unsynced, 'unit_cost' => 123.45]],
        ]);

        $this->act("{$order->id}/complete", ['claim_token' => $token, 'snapshot' => $snapshot])->assertOk()
            ->assertJsonPath('snapshot.sale_items.0.cost_price', 123.45);
    }

    public function test_legacy_fulfill_is_refused_under_a_live_claim_and_masking_hides_it_from_old_apps(): void
    {
        $order = $this->order();
        $this->claim($order)->assertOk();

        $this->flushHeaders()->actingAs($this->owner)->withHeaders(['X-Store-Id' => $this->store->id])
            ->postJson("/api/v1/app/online-orders/{$order->id}/fulfill", ['status' => 'fulfilled'])
            ->assertStatus(409)->assertJsonPath('code', 'claimed');

        $legacy = $this->flushHeaders()->actingAs($this->owner)->withHeaders(['X-Store-Id' => $this->store->id])->getJson('/api/v1/app/online-orders')->assertOk();
        $legacy->assertJsonPath('orders.0.order_status', 'packed');
        $this->assertArrayNotHasKey('claim_token', $legacy->json('orders.0'));
        $this->assertArrayNotHasKey('awaiting_sale', $legacy->json());

        $current = $this->flushHeaders()->actingAs($this->owner)->withHeaders($this->till($this->manager, 'DRX-B'))->getJson('/api/v1/app/online-orders')->assertOk();
        $current->assertJsonPath('orders.0.order_status', 'pending')
            ->assertJsonPath('orders.0.claim_live', true)
            ->assertJsonPath('orders.0.claimed_by_name', $this->cashier->name);
        $this->assertArrayNotHasKey('claim_token', $current->json('orders.0'));
        $this->assertSame('pending', $order->refresh()->order_status);
    }

    public function test_legacy_fulfill_without_a_claim_still_works_and_stamps_the_fulfilment(): void
    {
        $order = $this->order();

        $this->flushHeaders()->actingAs($this->owner)->withHeaders(['X-Store-Id' => $this->store->id, 'X-Device-Id' => 'DRX-OLD'])
            ->postJson("/api/v1/app/online-orders/{$order->id}/fulfill", ['status' => 'fulfilled', 'payment_confirmed' => true])->assertOk();

        $order->refresh();
        $this->assertSame('fulfilled', $order->order_status);
        $this->assertSame('DRX-OLD', $order->fulfilled_device_id);
        $this->assertNotNull($order->fulfilled_at);
        $this->assertNull($order->fulfilled_claim_token);
    }

    public function test_cancel_needs_void_refund_sales_and_respects_a_foreign_claim(): void
    {
        $order = $this->order();
        $token = $this->claim($order)->json('claim_token');

        $this->act("{$order->id}/cancel", [], $this->cashier)->assertStatus(403);
        $this->act("{$order->id}/cancel", [], $this->manager, 'DRX-B')->assertStatus(409)->assertJsonPath('code', 'claimed');
        $this->act("{$order->id}/cancel", ['claim_token' => $token], $this->manager, 'DRX-B')->assertOk();

        $order->refresh();
        $this->assertSame('cancelled', $order->order_status);
        $this->assertNull($order->claim_token);
        $this->act("{$order->id}/cancel", [], $this->manager, 'DRX-B')->assertStatus(409)->assertJsonPath('code', 'not_pending');
    }

    public function test_staff_without_the_permission_are_refused_on_every_fulfilment_path(): void
    {
        $outsider = $this->user('viewer', 'sales_staff', $this->store->id, []);
        $order = $this->order();

        $this->claim($order, $outsider)->assertStatus(403)->assertJsonPath('code', 'forbidden');
        $this->assertNull($order->refresh()->claim_token);

        $this->flushHeaders()->actingAs($this->owner)->withHeaders(['X-Store-Id' => $this->store->id, 'X-Acting-User-Id' => $outsider->id])
            ->postJson("/api/v1/app/online-orders/{$order->id}/fulfill", ['status' => 'cancelled'])->assertStatus(403);
        $this->assertSame('pending', $order->refresh()->order_status);

        $this->act("{$order->id}/ready", [], $outsider)->assertStatus(403)->assertJsonPath('code', 'forbidden');
        $this->assertNull($order->refresh()->ready_at);
        $this->act("{$order->id}/ready", [], $this->cashier)->assertOk();

        $this->claim($order, $this->cashier)->assertOk();
    }

    public function test_an_acting_user_from_another_store_is_ignored_in_favour_of_the_token_user(): void
    {
        $order = $this->order();
        $elsewhere = Store::create(['user_id' => $this->owner->id, 'name' => 'Other', 'store_slug' => 'o-'.Str::random(5), 'device_id' => 'WEB-O']);
        $stranger = $this->user('stranger', 'sales_staff', $elsewhere->id, ['process_sales']);

        $this->claim($order, $stranger)->assertOk();

        $this->assertSame($this->owner->id, OnlineOrder::find($order->id)->claimed_by_user_id);
    }
}
