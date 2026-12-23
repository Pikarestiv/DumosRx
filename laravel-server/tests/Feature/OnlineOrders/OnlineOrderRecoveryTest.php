<?php

namespace Tests\Feature\OnlineOrders;

use App\Models\ActivityLog;
use App\Models\Notification;
use App\Models\OnlineOrder;
use App\Models\OnlineOrderDuplicateSale;
use App\Models\Sale;
use App\Models\StockMovement;
use App\Models\SystemConfig;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;

class OnlineOrderRecoveryTest extends OnlineOrderTestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        SystemConfig::setVal('subscription_plans', ['tiers' => ['free' => ['features' => ['cloud_sync' => true], 'limits' => ['stores' => -1]]]]);
        StockMovement::create(['stock_batch_id' => $this->batch->id, 'product_id' => $this->product->id, 'store_id' => $this->store->id, 'movement_type' => 'purchase', 'quantity' => 10, 'performed_by' => $this->owner->id]);
    }

    private function fulfil(OnlineOrder $order, string $device = 'DRX-A'): array
    {
        $token = $this->claim($order, $this->cashier, $device)->json('claim_token');

        return $this->act("{$order->id}/complete", ['claim_token' => $token, 'snapshot' => $this->snapshot($order)], $this->cashier, $device)
            ->assertOk()->json('snapshot');
    }

    private function push(array $snapshot, string $device, ?string $version = '0.0.43'): TestResponse
    {
        $changes = [['table_name' => 'sales', 'operation' => 'INSERT', 'record_id' => $snapshot['sale']['id'], 'payload' => $snapshot['sale']]];
        foreach (['sale_items', 'sale_item_batches', 'stock_movements'] as $table) {
            foreach ($snapshot[$table] as $row) {
                $changes[] = ['table_name' => $table, 'operation' => 'INSERT', 'record_id' => $row['id'], 'payload' => $row];
            }
        }

        return $this->flushHeaders()->actingAs($this->owner)
            ->withHeaders(array_filter(['X-Store-Id' => $this->store->id, 'X-Device-Id' => $device, 'X-Device-Label' => "Till {$device}", 'X-App-Version' => $version]))
            ->postJson('/api/v1/app/sync/push', ['setup' => true, 'changes' => $changes]);
    }

    private function legacyCopy(array $snapshot): array
    {
        $saleId = (string) Str::uuid();
        $itemId = (string) Str::uuid();
        $copy = $snapshot;
        $copy['sale']['id'] = $saleId;
        $copy['sale_items'][0] = array_merge($snapshot['sale_items'][0], ['id' => $itemId, 'sale_id' => $saleId]);
        $copy['sale_item_batches'][0] = array_merge($snapshot['sale_item_batches'][0], ['id' => (string) Str::uuid(), 'sale_item_id' => $itemId]);
        $copy['stock_movements'][0] = array_merge($snapshot['stock_movements'][0], ['id' => (string) Str::uuid(), 'reference_id' => $saleId]);

        return $copy;
    }

    public function test_the_pushed_sale_marks_the_order_recorded_and_moves_stock_once_even_when_two_tills_push_it(): void
    {
        $order = $this->order();
        $snapshot = $this->fulfil($order);

        $this->push($snapshot, 'DRX-A')->assertOk()->assertJsonCount(0, 'failed');
        $this->push($snapshot, 'DRX-B')->assertOk()->assertJsonCount(0, 'failed');

        $this->assertNotNull($order->refresh()->sale_recorded_at);
        $this->assertSame(1, Sale::where('transaction_number', "ONL-{$order->id}")->count());
        $this->assertSame(8, (int) $this->batch->refresh()->quantity);
    }

    public function test_sale_state_is_awaiting_then_orphaned_after_ten_minutes_then_recorded(): void
    {
        $order = $this->order();
        $snapshot = $this->fulfil($order);
        $state = fn () => $this->flushHeaders()->actingAs($this->owner)->withHeaders($this->till($this->manager, 'DRX-B'))
            ->getJson('/api/v1/app/online-orders')->json('awaiting_sale.0.sale_state');

        $this->assertSame('awaiting', $state());
        $this->travel(11)->minutes();
        $this->assertSame('orphaned', $state());

        $this->push($snapshot, 'DRX-A')->assertOk();
        $this->assertSame('recorded', $order->refresh()->saleState());
    }

    public function test_orphans_alert_managers_once_and_never_write_a_sale(): void
    {
        $order = $this->order();
        $this->fulfil($order);
        $this->travel(11)->minutes();

        $this->artisan('storefront:alert-orphaned-sales')->assertSuccessful();
        $this->artisan('storefront:alert-orphaned-sales')->assertSuccessful();

        $alerted = Notification::where('online_order_id', $order->id)->where('title', 'Online order sale not recorded')->pluck('user_id')->sort()->values()->all();
        $this->assertSame(collect([$this->owner->id, $this->manager->id])->sort()->values()->all(), $alerted);
        $this->assertSame(0, Sale::count());
    }

    public function test_recover_is_for_the_owner_or_manage_online_store_and_is_logged(): void
    {
        $order = $this->order();
        $snapshot = $this->fulfil($order);

        $this->act("{$order->id}/recover", [], $this->cashier, 'DRX-B')->assertStatus(403);
        $response = $this->act("{$order->id}/recover", [], $this->manager, 'DRX-B')->assertOk();

        $this->assertSame($snapshot['sale']['id'], $response->json('snapshot.sale.id'));
        $this->assertSame('DRX-B', $order->refresh()->recovered_device_id);
        $this->assertSame(1, ActivityLog::where('action', 'ONLINE_ORDER_SALE_RECOVERED')->where('user_id', $this->manager->id)->count());
    }

    public function test_a_recovered_copy_and_the_original_till_returning_produce_one_sale(): void
    {
        $order = $this->order();
        $this->fulfil($order, 'DRX-A');
        $recovered = $this->act("{$order->id}/recover", [], $this->manager, 'DRX-B')->json('snapshot');

        $this->push($recovered, 'DRX-B')->assertOk()->assertJsonCount(0, 'failed');
        $this->act("{$order->id}/recover", [], $this->manager, 'DRX-B')->assertStatus(409)->assertJsonPath('code', 'already_recorded');
        $this->push($order->refresh()->fulfilment_snapshot, 'DRX-A')->assertOk()->assertJsonCount(0, 'failed');

        $this->assertSame(1, Sale::count());
        $this->assertSame(8, (int) $this->batch->refresh()->quantity);
    }

    public function test_resume_only_works_from_the_till_that_fulfilled(): void
    {
        $order = $this->order();
        $this->fulfil($order, 'DRX-A');

        $this->act("{$order->id}/resume", [], $this->cashier, 'DRX-B')->assertStatus(403)->assertJsonPath('code', 'wrong_device');
        $this->act("{$order->id}/resume", [], $this->cashier, 'DRX-A')->assertOk();
        $this->assertSame(1, ActivityLog::where('action', 'ONLINE_ORDER_SALE_RESUMED')->count());
    }

    public function test_a_legacy_second_sale_and_all_its_children_are_refused_with_no_stock_change(): void
    {
        $order = $this->order();
        $snapshot = $this->fulfil($order);
        $this->push($snapshot, 'DRX-A')->assertOk();
        $duplicate = $this->legacyCopy($snapshot);

        $response = $this->push($duplicate, 'DRX-OLD', null)->assertOk();

        $reasons = collect($response->json('failed'))->pluck('reason', 'table_name')->all();
        $this->assertSame(['sales', 'sale_items', 'sale_item_batches', 'stock_movements'], collect($response->json('failed'))->pluck('table_name')->all());
        $this->assertSame(['online_order_duplicate'], array_values(array_unique($reasons)));
        $this->assertSame(8, (int) $this->batch->refresh()->quantity);
        $this->assertSame(1, Sale::count());
        $this->assertSame(1, Notification::where('title', 'Duplicate online-order sale blocked')->where('user_id', $this->owner->id)->count());

        $later = $this->push($duplicate, 'DRX-OLD', null)->assertOk();
        $this->assertCount(4, $later->json('failed'));
        $this->assertSame(8, (int) $this->batch->refresh()->quantity);
        $this->assertSame(1, Notification::where('title', 'Duplicate online-order sale blocked')->where('user_id', $this->owner->id)->count());
    }

    public function test_another_tenants_sale_numbered_like_the_order_neither_records_nor_refuses_it(): void
    {
        $order = $this->order();
        $this->fulfil($order);
        $intruder = $this->user('intruder', 'store_owner');
        $theirs = \App\Models\Store::create(['user_id' => $intruder->id, 'name' => 'Other', 'store_slug' => 'other-'.Str::random(5), 'device_id' => 'WEB-OTHER']);
        $sale = ['id' => (string) Str::uuid(), 'transaction_number' => "ONL-{$order->id}", 'store_id' => $theirs->id, 'user_id' => $intruder->id,
            'subtotal' => 500, 'total_amount' => 500, 'amount_paid' => 500, 'change_given' => 0, 'payment_method' => 'cash', 'payment_status' => 'completed'];

        $this->flushHeaders()->actingAs($intruder)->withHeaders(['X-Store-Id' => $theirs->id, 'X-Device-Id' => 'DRX-THEIRS'])
            ->postJson('/api/v1/app/sync/push', ['setup' => true, 'changes' => [['table_name' => 'sales', 'operation' => 'INSERT', 'record_id' => $sale['id'], 'payload' => $sale]]])
            ->assertOk()->assertJsonCount(0, 'failed');

        $this->assertNull($order->refresh()->sale_recorded_at);
        $this->assertSame(0, OnlineOrderDuplicateSale::count());
        $this->assertSame(0, Notification::where('title', 'Duplicate online-order sale blocked')->count());
    }

    public function test_a_legacy_sale_arriving_before_the_claimed_sale_is_refused_and_the_claimed_one_kept(): void
    {
        $order = $this->order();
        $snapshot = $this->fulfil($order);

        $this->push($this->legacyCopy($snapshot), 'DRX-OLD', null)->assertOk()->assertJsonCount(4, 'failed');
        $this->push($snapshot, 'DRX-A')->assertOk()->assertJsonCount(0, 'failed');

        $this->assertSame($snapshot['sale']['id'], Sale::where('transaction_number', "ONL-{$order->id}")->value('id'));
        $this->assertSame(8, (int) $this->batch->refresh()->quantity);
    }

    public function test_phantom_verify_refuses_a_real_sale_and_repaired_is_stamped_once(): void
    {
        $order = $this->order();
        $snapshot = $this->fulfil($order);
        $this->push($snapshot, 'DRX-A');
        $duplicate = $this->legacyCopy($snapshot);
        $this->push($duplicate, 'DRX-OLD', null);
        $phantomId = $duplicate['sale']['id'];

        $listed = $this->flushHeaders()->actingAs($this->owner)->withHeaders($this->till($this->manager, 'DRX-OLD'))->getJson('/api/v1/app/online-orders/duplicate-sales');
        $this->assertSame([$phantomId], collect($listed->json('duplicates'))->pluck('sale_id')->all());

        $this->act("duplicate-sales/{$phantomId}/verify", [], $this->cashier, 'DRX-OLD')->assertStatus(403);
        $verified = $this->act("duplicate-sales/{$phantomId}/verify", [], $this->manager, 'DRX-OLD')->assertOk();
        $this->assertSame([$duplicate['stock_movements'][0]['id']], $verified->json('refused_ids.stock_movements'));

        OnlineOrderDuplicateSale::create(['online_order_id' => $order->id, 'store_id' => $this->store->id, 'sale_id' => $snapshot['sale']['id'], 'detected_at' => now()]);
        $this->act("duplicate-sales/{$snapshot['sale']['id']}/verify", [], $this->manager, 'DRX-A')->assertStatus(409)->assertJsonPath('code', 'sale_is_real');

        $first = $this->act("duplicate-sales/{$phantomId}/repaired", ['row_counts' => ['sales' => 1]], $this->manager, 'DRX-OLD')->assertOk()->json('repaired_at');
        $this->travel(1)->minutes();
        $this->assertSame($first, $this->act("duplicate-sales/{$phantomId}/repaired", [], $this->manager, 'DRX-OLD')->json('repaired_at'));
        $this->assertSame(1, ActivityLog::where('action', 'ONLINE_ORDER_DUPLICATE_REPAIRED')->count());
    }
}
