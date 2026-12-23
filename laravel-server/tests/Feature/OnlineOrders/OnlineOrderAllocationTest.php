<?php

namespace Tests\Feature\OnlineOrders;

use App\Models\ActivityLog;
use App\Models\InventoryUnit;
use App\Models\InventoryUnitConflict;
use App\Models\Notification;
use App\Models\OnlineOrder;
use App\Models\StockMovement;
use App\Models\SystemConfig;
use Illuminate\Support\Str;

class OnlineOrderAllocationTest extends OnlineOrderTestCase
{
    private array $units = [];

    protected function setUp(): void
    {
        parent::setUp();
        $this->product->forceFill(['unit_tracking' => 'imei'])->save();
        foreach (['490154203237518', '356938035643809', '353918052340219'] as $imei) {
            $unit = InventoryUnit::create(['store_id' => $this->store->id, 'product_id' => $this->product->id, 'stock_batch_id' => $this->batch->id, 'imei_1' => $imei]);
            $unit->forceFill(['identity_status' => 'verified'])->save();
            $this->units[] = $unit;
        }
    }

    private function claimed(OnlineOrder $order, $as = null, string $device = 'DRX-A'): string
    {
        return $this->claim($order, $as ?? $this->cashier, $device)->assertOk()->json('claim_token');
    }

    private function allocate(OnlineOrder $order, string $token, array $unitIds, $as = null, string $device = 'DRX-A')
    {
        $line = $order->items()->first()->id;

        return $this->act("{$order->id}/claim/allocate", ['claim_token' => $token, 'units' => array_map(fn ($id) => ['online_order_item_id' => $line, 'inventory_unit_id' => $id, 'picked_by' => 'scan'], $unitIds)], $as ?? $this->cashier, $device);
    }

    private function poll(): array
    {
        return $this->flushHeaders()->actingAs($this->owner)->withHeaders($this->till($this->manager, 'DRX-B'))->getJson('/api/v1/app/online-orders')->json('orders');
    }

    public function test_allocate_replaces_the_set_idempotently_and_shows_in_the_poll_only_while_the_claim_lives(): void
    {
        $order = $this->order([], 1);
        $token = $this->claimed($order);

        $this->allocate($order, $token, [$this->units[0]->id])->assertOk();
        $this->allocate($order, $token, [$this->units[1]->id])->assertOk();
        $this->allocate($order, $token, [$this->units[1]->id])->assertOk()->assertJsonPath('inventory_unit_ids', [$this->units[1]->id]);
        $this->assertSame([$this->units[1]->id], $this->poll()[0]['allocated_unit_ids']);

        $this->travel(301)->seconds();
        $this->assertSame([], $this->poll()[0]['allocated_unit_ids']);
        $this->allocate($order, $token, [$this->units[0]->id])->assertStatus(409)->assertJsonPath('code', 'claim_expired');
        $this->assertSame(3, ActivityLog::where('action', 'ONLINE_ORDER_DEVICES_ALLOCATED')->count());
    }

    public function test_two_orders_cannot_hold_the_same_device_until_the_first_claim_is_released(): void
    {
        $first = $this->order([], 1);
        $second = $this->order([], 1);
        $tokenA = $this->claimed($first);
        $tokenB = $this->claimed($second, $this->manager, 'DRX-B');
        $this->allocate($first, $tokenA, [$this->units[0]->id])->assertOk();

        $this->allocate($second, $tokenB, [$this->units[0]->id], $this->manager, 'DRX-B')
            ->assertStatus(409)->assertJsonPath('code', 'unit_unavailable')->assertJsonPath('message', fn ($m) => str_contains($m, 'being packed for another online order'));

        $this->act("{$first->id}/claim/release", ['claim_token' => $tokenA])->assertOk();
        $this->allocate($second, $tokenB, [$this->units[0]->id], $this->manager, 'DRX-B')->assertOk();
    }

    public function test_a_takeover_voids_the_old_holders_allocation(): void
    {
        $order = $this->order([], 1);
        $old = $this->claimed($order);
        $this->allocate($order, $old, [$this->units[0]->id])->assertOk();

        $new = $this->act("{$order->id}/claim/takeover", [], $this->manager, 'DRX-B')->assertOk()->json('claim_token');

        $this->assertSame([], $this->poll()[0]['allocated_unit_ids']);
        $this->allocate($order, $old, [$this->units[0]->id])->assertStatus(409)->assertJsonPath('code', 'claim_lost');
        $this->allocate($order, $new, [$this->units[0]->id], $this->manager, 'DRX-B')->assertOk();
    }

    public function test_allocation_refuses_structural_mismatches(): void
    {
        $order = $this->order([], 1);
        $token = $this->claimed($order);

        $this->allocate($order, $token, [$this->units[0]->id, $this->units[1]->id])->assertStatus(422);
        $this->allocate($order, $token, [$this->units[0]->id, $this->units[0]->id])->assertStatus(422);
        $this->act("{$order->id}/claim/allocate", ['claim_token' => $token, 'units' => [['online_order_item_id' => (string) Str::uuid(), 'inventory_unit_id' => $this->units[0]->id]]])->assertStatus(422);
    }

    public function test_complete_must_match_the_held_devices_and_storefront_availability_counts_them_once(): void
    {
        $service = app(\App\Services\Storefront\StorefrontCheckoutService::class);
        $order = $this->order([], 1);
        $this->assertSame(2.0, $service->availableQuantity($this->store, $this->product->id));
        $token = $this->claimed($order);
        $this->allocate($order, $token, [$this->units[0]->id])->assertOk();
        $this->assertSame(2.0, $service->availableQuantity($this->store, $this->product->id));

        $snapshot = fn (string $unitId) => tap($this->snapshot($order), function (&$s) use ($unitId) {
            $s['stock_movements'] = [['id' => (string) Str::uuid(), 'stock_batch_id' => $this->batch->id, 'product_id' => $this->product->id, 'movement_type' => 'sale', 'quantity' => -1, 'reference_id' => $s['sale']['id'], 'reference_type' => 'sale', 'store_id' => $this->store->id, 'inventory_unit_id' => $unitId]];
            $s['device_picks'] = [['inventory_unit_id' => $unitId, 'picked_by' => 'scan']];
        });
        $this->act("{$order->id}/complete", ['claim_token' => $token, 'snapshot' => $snapshot($this->units[1]->id)])->assertStatus(409)->assertJsonPath('code', 'unit_unavailable');
        $this->act("{$order->id}/complete", ['claim_token' => $token, 'snapshot' => $snapshot($this->units[0]->id)])->assertOk();
        $this->assertSame(2.0, $service->availableQuantity($this->store, $this->product->id));
    }

    public function test_an_offline_till_selling_a_reserved_device_raises_an_alert_and_reallocating_resolves_it(): void
    {
        SystemConfig::setVal('subscription_plans', ['tiers' => ['free' => ['features' => ['cloud_sync' => true], 'limits' => ['stores' => -1]]]]);
        $order = $this->order([], 1);
        $token = $this->claimed($order);
        $this->allocate($order, $token, [$this->units[0]->id])->assertOk();

        $movement = ['id' => (string) Str::uuid(), 'stock_batch_id' => $this->batch->id, 'product_id' => $this->product->id, 'store_id' => $this->store->id, 'movement_type' => 'sale', 'quantity' => -1, 'reference_id' => (string) Str::uuid(), 'reference_type' => 'sale', 'inventory_unit_id' => $this->units[0]->id];
        $this->flushHeaders()->actingAs($this->owner)->withHeaders(['X-Store-Id' => $this->store->id, 'X-Device-Id' => 'DRX-OFF', 'X-App-Version' => '0.0.43'])
            ->postJson('/api/v1/app/sync/push', ['changes' => [['table_name' => 'stock_movements', 'operation' => 'INSERT', 'record_id' => $movement['id'], 'payload' => $movement]]])
            ->assertOk()->assertJsonCount(0, 'failed');

        $this->assertSame(1, StockMovement::where('inventory_unit_id', $this->units[0]->id)->count());
        $incident = InventoryUnitConflict::where('type', 'reservation')->sole();
        $this->assertSame($order->id, $incident->value);
        $this->assertEqualsCanonicalizing([$this->owner->id, $this->manager->id, $this->cashier->id], Notification::where('title', 'Reserved device sold at the till')->pluck('user_id')->all());
        $this->allocate($order, $token, [$this->units[0]->id])->assertStatus(409);

        $this->allocate($order, $token, [$this->units[1]->id])->assertOk();
        $incident->refresh();
        $this->assertSame(['reallocated', $this->cashier->id], [$incident->resolution, $incident->resolved_by_user_id]);
    }

    public function test_a_manager_can_close_a_reservation_incident_with_a_note_and_cancelling_the_order_closes_it_too(): void
    {
        $order = $this->order([], 1);
        $token = $this->claimed($order);
        $this->allocate($order, $token, [$this->units[0]->id])->assertOk();
        StockMovement::create(['stock_batch_id' => $this->batch->id, 'product_id' => $this->product->id, 'store_id' => $this->store->id, 'movement_type' => 'sale', 'quantity' => -1, 'performed_by' => $this->owner->id, 'inventory_unit_id' => $this->units[0]->id]);
        app(\App\Services\OnlineOrders\ReservationConflicts::class)->check($this->units[0]);
        $incident = InventoryUnitConflict::where('type', 'reservation')->sole();

        $api = fn ($as) => $this->flushHeaders()->actingAs($this->owner)->withHeaders($this->till($as))->postJson("/api/v1/app/inventory-units/conflicts/{$incident->id}/acknowledge", ['note' => 'customer took a different colour']);
        $api($this->cashier)->assertStatus(403);
        $api($this->manager)->assertOk();
        $this->assertSame('acknowledged', $incident->refresh()->resolution);
        $this->assertSame(1, ActivityLog::where('action', 'ONLINE_ORDER_RESERVATION_CONFLICT_RESOLVED')->count());

        InventoryUnitConflict::create(['owner_user_id' => $this->owner->id, 'type' => 'reservation', 'kind' => 'order', 'value' => $order->id, 'holder_unit_id' => $this->units[0]->id, 'detected_at' => now(), 'open_key' => 'reservation|x|'.$order->id]);
        $this->act("{$order->id}/cancel", ['claim_token' => $token], $this->manager)->assertOk();
        $this->assertSame(0, InventoryUnitConflict::where('type', 'reservation')->whereNull('resolved_at')->count());
    }

    public function test_old_apps_never_see_allocation_fields(): void
    {
        $order = $this->order([], 1);
        $token = $this->claimed($order);
        $this->allocate($order, $token, [$this->units[0]->id])->assertOk();

        $legacy = $this->flushHeaders()->actingAs($this->owner)->withHeaders(['X-Store-Id' => $this->store->id])->getJson('/api/v1/app/online-orders')->json('orders.0');
        $this->assertArrayNotHasKey('allocated_unit_ids', $legacy);
        $this->assertSame('packed', $legacy['order_status']);
    }

    /** @return list<string> data statements run after the order row lock while $work runs (schema probes dropped) */
    private function statements(callable $work): array
    {
        $sql = [];
        \Illuminate\Support\Facades\DB::listen(function ($q) use (&$sql) {
            $sql[] = strtolower($q->sql);
        });
        $work();
        $lock = $this->firstIndex($sql, 'from "online_orders" where "store_id" = ? and "id" = ?');

        return array_values(array_filter(array_slice($sql, $lock + 1), fn ($q) => ! str_contains($q, 'pragma_') && ! str_contains($q, 'sqlite_master')));
    }

    private function firstIndex(array $sql, string $needle): int
    {
        foreach ($sql as $i => $statement) {
            if (str_contains($statement, $needle)) {
                return $i;
            }
        }

        return PHP_INT_MAX;
    }

    public function test_allocate_and_complete_lock_the_devices_before_any_other_read_after_the_order_lock(): void
    {
        $order = $this->order([], 1);
        $token = $this->claimed($order);

        $allocate = $this->statements(fn () => $this->allocate($order, $token, [$this->units[0]->id])->assertOk());
        $devices = $this->firstIndex($allocate, 'from "inventory_units"');
        $this->assertLessThan($this->firstIndex($allocate, 'from "online_order_items"'), $devices);
        $this->assertSame(0, $devices);

        $snapshot = $this->snapshot($order);
        $snapshot['stock_movements'][0]['inventory_unit_id'] = $this->units[0]->id;
        $snapshot['device_picks'] = [['inventory_unit_id' => $this->units[0]->id, 'picked_by' => 'scan']];
        $complete = $this->statements(fn () => $this->act("{$order->id}/complete", ['claim_token' => $token, 'snapshot' => $snapshot])->assertOk());
        $devices = $this->firstIndex($complete, 'from "inventory_units"');
        $this->assertLessThan($this->firstIndex($complete, 'from "online_order_items"'), $devices);
        $this->assertSame(0, $devices);
    }

    public function test_allocate_deletes_only_existing_allocations_by_primary_key_so_it_never_gap_locks_the_order_index(): void
    {
        $order = $this->order([], 1);
        $token = $this->claimed($order);

        $first = $this->statements(fn () => $this->allocate($order, $token, [$this->units[0]->id])->assertOk());
        $this->assertSame([], array_values(array_filter($first, fn ($q) => str_starts_with($q, 'delete from "online_order_unit_allocations"'))));

        $again = $this->statements(fn () => $this->allocate($order, $token, [$this->units[1]->id])->assertOk());
        $deletes = array_values(array_filter($again, fn ($q) => str_starts_with($q, 'delete from "online_order_unit_allocations"')));
        $this->assertCount(1, $deletes);
        $this->assertStringContainsString('where "online_order_unit_allocations"."id" in', $deletes[0]);
        $this->assertSame([$this->units[1]->id], \App\Models\OnlineOrderUnitAllocation::where('online_order_id', $order->id)->pluck('inventory_unit_id')->all());
    }

    public function test_devices_in_more_than_two_hundred_unsynced_fulfilments_all_stay_held(): void
    {
        $extra = [];
        for ($i = 0; $i < 201; $i++) {
            $unit = InventoryUnit::create(['store_id' => $this->store->id, 'product_id' => $this->product->id, 'stock_batch_id' => $this->batch->id, 'imei_1' => (string) (100000000000000 + $i)]);
            $unit->forceFill(['identity_status' => 'verified'])->save();
            $extra[] = $unit->id;
            (new OnlineOrder)->forceFill([
                'store_id' => $this->store->id, 'customer_name' => "C{$i}", 'customer_phone' => '0', 'total_amount' => 500, 'payment_method' => 'in_store',
                'payment_status' => 'paid', 'order_status' => 'fulfilled', 'fulfilled_at' => now(),
                'fulfilment_snapshot' => ['stock_movements' => [['inventory_unit_id' => $unit->id]]],
            ])->save();
        }

        $held = app(\App\Services\Units\UnitAvailability::class)->heldBySnapshots($this->store->id);
        $this->assertCount(201, $held);

        $order = $this->order([], 1);
        $token = $this->claimed($order);
        $this->allocate($order, $token, [end($extra)])->assertStatus(409)->assertJsonPath('code', 'unit_unavailable');
    }

    public function test_a_device_in_an_unsynced_fulfilment_older_than_the_cutoff_is_no_longer_held(): void
    {
        foreach ([2, 25] as $hours) {
            (new OnlineOrder)->forceFill([
                'store_id' => $this->store->id, 'customer_name' => "H{$hours}", 'customer_phone' => '0', 'total_amount' => 500, 'payment_method' => 'in_store',
                'payment_status' => 'paid', 'order_status' => 'fulfilled', 'fulfilled_at' => now()->subHours($hours),
                'fulfilment_snapshot' => ['stock_movements' => [['inventory_unit_id' => $this->units[$hours === 2 ? 0 : 1]->id]]],
            ])->save();
        }

        $held = app(\App\Services\Units\UnitAvailability::class)->heldBySnapshots($this->store->id);

        $this->assertSame([$this->units[0]->id], array_keys($held));
    }
}
