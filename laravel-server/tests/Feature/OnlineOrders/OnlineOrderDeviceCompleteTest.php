<?php

namespace Tests\Feature\OnlineOrders;

use App\Models\ActivityLog;
use App\Models\InventoryUnit;
use App\Models\OnlineOrder;
use App\Models\StockMovement;
use Illuminate\Support\Str;

class OnlineOrderDeviceCompleteTest extends OnlineOrderTestCase
{
    private array $units = [];

    protected function setUp(): void
    {
        parent::setUp();
        $this->product->forceFill(['unit_tracking' => 'imei'])->save();
        foreach (['490154203237518', '356938035643809', '353918052340215'] as $imei) {
            $this->units[] = InventoryUnit::create(['store_id' => $this->store->id, 'product_id' => $this->product->id, 'stock_batch_id' => $this->batch->id, 'imei_1' => $imei])
                ->forceFill(['identity_status' => 'verified']);
            end($this->units)->save();
        }
    }

    private function deviceSnapshot(OnlineOrder $order, array $unitIds, array $pick = ['picked_by' => 'scan']): array
    {
        $base = $this->snapshot($order);
        $saleId = $base['sale']['id'];
        $base['stock_movements'] = array_map(fn ($id) => [
            'id' => (string) Str::uuid(), 'stock_batch_id' => $this->batch->id, 'product_id' => $this->product->id, 'movement_type' => 'sale',
            'quantity' => -1, 'reference_id' => $saleId, 'reference_type' => 'sale', 'store_id' => $this->store->id, 'inventory_unit_id' => $id,
        ], $unitIds);
        $base['device_picks'] = array_map(fn ($id) => array_merge(['inventory_unit_id' => $id], $pick), $unitIds);

        return $base;
    }

    private function completeWith(OnlineOrder $order, callable $snapshot, ?\App\Models\User $as = null)
    {
        $token = $this->claim($order, $as ?? $this->cashier)->json('claim_token');

        return $this->act("{$order->id}/complete", ['claim_token' => $token, 'snapshot' => $snapshot($order)], $as ?? $this->cashier);
    }

    public function test_a_scanned_verified_device_completes_the_order(): void
    {
        $order = $this->order([], 2);

        $this->completeWith($order, fn ($o) => $this->deviceSnapshot($o, [$this->units[0]->id, $this->units[1]->id]))->assertOk();
    }

    public function test_structural_mismatches_are_refused_with_422(): void
    {
        $order = $this->order([], 2);
        $this->completeWith($order, fn ($o) => $this->deviceSnapshot($o, [$this->units[0]->id]))->assertStatus(422);
        $this->completeWith($order, fn ($o) => $this->deviceSnapshot($o, [$this->units[0]->id, $this->units[0]->id]))->assertStatus(422);

        $other = \App\Models\Store::create(['user_id' => $this->owner->id, 'name' => 'Other', 'store_slug' => 'o-'.Str::random(4), 'device_id' => 'WEB-X']);
        $foreign = InventoryUnit::create(['store_id' => $other->id, 'product_id' => $this->product->id, 'imei_1' => '111111111111116']);
        $this->completeWith($order, fn ($o) => $this->deviceSnapshot($o, [$this->units[0]->id, $foreign->id]))->assertStatus(422);
        $this->assertSame('pending', $order->refresh()->order_status);
    }

    public function test_a_sold_unverified_or_otherwise_fulfilled_device_is_unit_unavailable(): void
    {
        StockMovement::create(['stock_batch_id' => $this->batch->id, 'product_id' => $this->product->id, 'store_id' => $this->store->id, 'movement_type' => 'sale', 'quantity' => -1, 'performed_by' => $this->owner->id, 'inventory_unit_id' => $this->units[0]->id]);
        $this->units[1]->forceFill(['identity_status' => null])->save();

        $order = $this->order([], 1);
        $this->completeWith($order, fn ($o) => $this->deviceSnapshot($o, [$this->units[0]->id]))
            ->assertStatus(409)->assertJsonPath('code', 'unit_unavailable')->assertJsonPath('message', fn ($m) => str_contains($m, 'IMEI 490154203237518'));
        $this->completeWith($order, fn ($o) => $this->deviceSnapshot($o, [$this->units[1]->id]))->assertStatus(409);

        $this->completeWith($order, fn ($o) => $this->deviceSnapshot($o, [$this->units[2]->id]))->assertOk();
        $second = $this->order([], 1);
        $this->completeWith($second, fn ($o) => $this->deviceSnapshot($o, [$this->units[2]->id]))
            ->assertStatus(409)->assertJsonPath('message', fn ($m) => str_contains($m, 'already fulfilled'));
    }

    public function test_an_unconfirmed_device_is_accepted_only_when_scanned(): void
    {
        StockMovement::create(['stock_batch_id' => $this->batch->id, 'product_id' => $this->product->id, 'store_id' => $this->store->id, 'movement_type' => 'adjustment', 'quantity' => -1, 'performed_by' => $this->owner->id, 'status' => 'needs_attribution']);
        $order = $this->order([], 1);

        $this->completeWith($order, fn ($o) => $this->deviceSnapshot($o, [$this->units[0]->id], ['picked_by' => 'typed', 'confirmed_by_user_id' => $this->manager->id]))
            ->assertStatus(409)->assertJsonPath('code', 'unit_unavailable');
        $this->completeWith($order, fn ($o) => $this->deviceSnapshot($o, [$this->units[0]->id]))->assertOk();
    }

    public function test_typed_entry_needs_a_manager_who_is_not_the_packer_and_is_logged(): void
    {
        $order = $this->order([], 1);
        $typed = fn (?string $by) => fn ($o) => $this->deviceSnapshot($o, [$this->units[0]->id], array_filter(['picked_by' => 'typed', 'confirmed_by_user_id' => $by]));

        $this->completeWith($order, $typed(null))->assertStatus(422);
        $this->completeWith($order, $typed($this->cashier->id))->assertStatus(422);
        $this->completeWith($order, $typed($this->manager->id), $this->manager)->assertStatus(422);
        $this->assertSame(0, ActivityLog::where('action', 'ONLINE_ORDER_DEVICE_TYPED_ENTRY')->count());

        $this->completeWith($order, $typed($this->manager->id))->assertOk();
        $this->assertSame($this->manager->id, ActivityLog::where('action', 'ONLINE_ORDER_DEVICE_TYPED_ENTRY')->sole()->properties['confirmed_by_user_id']);
    }

    public function test_storefront_availability_is_the_smaller_of_stock_and_available_devices(): void
    {
        $service = app(\App\Services\Storefront\StorefrontCheckoutService::class);
        $this->assertSame(3.0, $service->availableQuantity($this->store, $this->product->id));

        $this->units[0]->forceFill(['identity_status' => 'conflict'])->save();
        $this->order([], 1);
        $this->assertSame(1.0, $service->availableQuantity($this->store, $this->product->id));
    }

    public function test_a_typed_entry_from_a_staff_members_own_login_is_refused_because_no_till_pin_backs_it(): void
    {
        $order = $this->order([], 1);
        $headers = ['X-Store-Id' => $this->store->id, 'X-Device-Id' => 'DRX-S'];
        $token = $this->flushHeaders()->actingAs($this->cashier)->withHeaders($headers)->postJson("/api/v1/app/online-orders/{$order->id}/claim")->assertOk()->json('claim_token');
        $snapshot = $this->deviceSnapshot($order, [$this->units[0]->id], ['picked_by' => 'typed', 'confirmed_by_user_id' => $this->manager->id]);

        $this->flushHeaders()->actingAs($this->cashier)->withHeaders($headers)
            ->postJson("/api/v1/app/online-orders/{$order->id}/complete", ['claim_token' => $token, 'snapshot' => $snapshot])
            ->assertStatus(422)->assertJsonPath('message', fn ($m) => str_contains($m, 'store account'));
    }
}
