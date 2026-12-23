<?php

namespace Tests\Feature\Units;

use App\Models\InventoryUnit;
use App\Models\InventoryUnitConflict;
use App\Models\Notification;
use App\Models\Product;

class UnitIdentitySettlementTest extends UnitSyncTestCase
{
    private function identityOf(string $id): ?string
    {
        return InventoryUnit::withTrashed()->find($id)?->identity_status;
    }

    public function test_a_registered_device_is_verified_by_the_push_and_re_versioned_for_the_pull(): void
    {
        $row = $this->unitRow($this->storeA, ['identity_status' => 'conflict', 'imei_1' => '4901 5420 3237 518']);

        $this->push($this->storeA, [['inventory_units', $row]])->assertOk()->assertJsonCount(0, 'failed');

        $unit = InventoryUnit::find($row['id']);
        $this->assertSame('490154203237518', $unit->imei_1);
        $this->assertSame('verified', $unit->identity_status);
        $this->assertSame(2, $unit->_version);
    }

    public function test_the_same_imei_registered_at_two_branches_verifies_the_first_and_conflicts_the_second(): void
    {
        $first = $this->unitRow($this->storeA);
        $second = $this->unitRow($this->storeB, ['created_at' => now()->addMinute()->toIso8601String()]);

        $this->push($this->storeA, [['inventory_units', $first]])->assertOk();
        $this->push($this->storeB, [['inventory_units', $second]])->assertOk()->assertJsonCount(0, 'failed');

        $this->assertSame('verified', $this->identityOf($first['id']));
        $this->assertSame('conflict', $this->identityOf($second['id']));
        $conflict = InventoryUnitConflict::whereNull('resolved_at')->sole();
        $this->assertSame([$first['id'], $second['id']], [$conflict->holder_unit_id, $conflict->conflicting_unit_id]);

        $this->push($this->storeB, [['inventory_units', $second]])->assertOk();
        $this->assertSame(1, InventoryUnitConflict::count());
    }

    public function test_a_dual_sim_imei_2_matching_another_devices_imei_1_conflicts(): void
    {
        $first = $this->unitRow($this->storeA, ['imei_1' => '111111111111116']);
        $dual = $this->unitRow($this->storeA, ['imei_1' => '222222222222222', 'imei_2' => '111111111111116', 'created_at' => now()->addMinute()->toIso8601String()]);

        $this->push($this->storeA, [['inventory_units', $first], ['inventory_units', $dual]])->assertOk();

        $this->assertSame('verified', $this->identityOf($first['id']));
        $this->assertSame('conflict', $this->identityOf($dual['id']));
    }

    public function test_a_transfer_destination_takes_the_claim_even_before_the_source_exit_arrives(): void
    {
        $source = $this->unitRow($this->storeA);
        $this->push($this->storeA, [['inventory_units', $source]])->assertOk();
        $destination = $this->unitRow($this->storeB, ['source_unit_id' => $source['id'], 'registered_via' => 'transfer']);

        $this->push($this->storeB, [['inventory_units', $destination]])->assertOk();

        $this->assertSame('verified', $this->identityOf($destination['id']));
        $this->assertSame(0, InventoryUnitConflict::whereNull('resolved_at')->count());
        $this->push($this->storeA, [['stock_movements', $this->movementRow($this->storeA, $source['id'], -1, ['movement_type' => 'transfer_out'])]])->assertOk();
        $this->assertSame('verified', $this->identityOf($destination['id']));
    }

    public function test_a_trade_in_whose_earlier_sale_syncs_late_is_auto_resolved_as_superseded(): void
    {
        $soldAt = now()->subHour();
        $original = $this->unitRow($this->storeA, ['created_at' => now()->subDays(2)->toIso8601String()]);
        $this->push($this->storeA, [['inventory_units', $original]])->assertOk();
        $tradeIn = $this->unitRow($this->storeB, ['registered_via' => 'stock']);

        $this->push($this->storeB, [['inventory_units', $tradeIn]])->assertOk();
        $this->assertSame('conflict', $this->identityOf($tradeIn['id']));

        $this->push($this->storeA, [['stock_movements', $this->movementRow($this->storeA, $original['id'], -1, ['movement_date' => $soldAt->toIso8601String()])]])->assertOk();

        $this->assertSame('verified', $this->identityOf($tradeIn['id']));
        $this->assertSame('superseded', InventoryUnitConflict::sole()->resolution);
    }

    public function test_two_tills_selling_one_device_open_one_sold_twice_incident_with_alerts_and_close_on_return(): void
    {
        $unit = $this->unitRow($this->storeA);
        $this->push($this->storeA, [['inventory_units', $unit]])->assertOk();
        $saleOne = $this->movementRow($this->storeA, $unit['id'], -1);
        $saleTwo = $this->movementRow($this->storeA, $unit['id'], -1);

        $this->push($this->storeA, [['stock_movements', $saleOne]])->assertOk();
        $this->push($this->storeA, [['stock_movements', $saleTwo]])->assertOk()->assertJsonCount(0, 'failed');
        $this->push($this->storeA, [['stock_movements', $saleTwo]])->assertOk();

        $incident = InventoryUnitConflict::where('type', 'sold_twice')->sole();
        $this->assertNull($incident->resolved_at);
        $this->assertEqualsCanonicalizing([$saleOne['reference_id'], $saleTwo['reference_id']], $incident->sale_ids);
        $this->assertSame(1, Notification::where('title', 'Device sold twice')->where('user_id', $this->owner->id)->count());

        $this->push($this->storeA, [['stock_movements', $this->movementRow($this->storeA, $unit['id'], 1)]])->assertOk();
        $this->assertNotNull($incident->refresh()->resolved_at);
        $this->assertSame(1, InventoryUnitConflict::where('type', 'sold_twice')->count());
    }

    public function test_a_device_with_no_identifier_or_a_moved_store_is_refused(): void
    {
        $blank = $this->unitRow($this->storeA, ['imei_1' => '  ']);
        $this->push($this->storeA, [['inventory_units', $blank]])->assertOk()->assertJsonPath('failed.0.reason', 'invalid');

        $unit = $this->unitRow($this->storeA);
        $this->push($this->storeA, [['inventory_units', $unit]])->assertOk();
        $this->push($this->storeA, [['inventory_units', ['id' => $unit['id'], 'store_id' => $this->storeB->id]]], null, 'UPDATE')
            ->assertOk()->assertJsonPath('failed.0.reason', 'forbidden');
        $this->assertSame($this->storeA->id, InventoryUnit::find($unit['id'])->store_id);
    }

    public function test_write_permissions_follow_the_device_rules(): void
    {
        $cashier = $this->staff('sales_staff', ['process_sales']);
        $viaStock = $this->unitRow($this->storeA);
        $viaPos = $this->unitRow($this->storeA, ['imei_1' => '333333333333333', 'registered_via' => 'pos']);

        $this->push($this->storeA, [['inventory_units', $viaStock], ['inventory_units', $viaPos]], $cashier)
            ->assertOk()->assertJsonPath('failed.0.reason', 'permission_denied')->assertJsonCount(1, 'failed');
        $this->assertNull(InventoryUnit::find($viaStock['id']));
        $this->assertNotNull(InventoryUnit::find($viaPos['id']));

        $this->push($this->storeA, [['inventory_units', ['id' => $viaPos['id'], 'imei_1' => '444444444444444']]], $cashier, 'UPDATE')
            ->assertJsonPath('failed.0.reason', 'permission_denied');

        $this->push($this->storeA, [['stock_movements', $this->movementRow($this->storeA, $viaPos['id'], -1)]]);
        $manager = $this->staff('manager', ['edit_batch_details', 'adjust_stock_counts']);
        $this->push($this->storeA, [['inventory_units', ['id' => $viaPos['id']]]], $manager, 'DELETE')
            ->assertJsonPath('failed.0.reason', 'unit_has_history');
    }

    public function test_a_movement_naming_another_businesss_device_is_refused(): void
    {
        $other = \App\Models\User::create(['first_name' => 'O', 'last_name' => 'T', 'email' => 'other@dumosrx.com', 'password' => bcrypt('x'), 'role' => 'store_owner']);
        $otherStore = \App\Models\Store::create(['user_id' => $other->id, 'name' => 'O', 'store_slug' => 'other-s', 'device_id' => 'WEB-O']);
        $foreign = InventoryUnit::create(['store_id' => $otherStore->id, 'product_id' => $this->phoneA->id, 'imei_1' => '555555555555555']);

        $this->push($this->storeA, [['stock_movements', $this->movementRow($this->storeA, $foreign->id, -1)]])
            ->assertOk()->assertJsonPath('failed.0.reason', 'forbidden');
    }

    public function test_unit_tracking_is_normalised_and_survives_an_old_client_product_resend(): void
    {
        $this->push($this->storeA, [['products', ['id' => $this->phoneA->id, 'unit_tracking' => 'barcode']]], null, 'UPDATE')->assertOk();
        $this->assertNull(Product::find($this->phoneA->id)->unit_tracking);

        $this->push($this->storeA, [['products', ['id' => $this->phoneA->id, 'unit_tracking' => 'serial']]], null, 'UPDATE')->assertOk();
        $this->push($this->storeA, [['products', ['id' => $this->phoneA->id, 'name' => 'Phone X Pro', 'selling_price' => 120000]]], null, 'UPDATE', null)->assertOk();
        $this->assertSame('serial', Product::find($this->phoneA->id)->unit_tracking);
    }

    public function test_devices_are_pulled_by_every_bundle_but_only_for_the_callers_store(): void
    {
        $mine = $this->unitRow($this->storeA);
        $theirs = $this->unitRow($this->storeB, ['imei_1' => '666666666666666']);
        $this->push($this->storeA, [['inventory_units', $mine]]);
        $this->push($this->storeB, [['inventory_units', $theirs]]);

        $pull = fn (?string $version) => $this->flushHeaders()->actingAs($this->owner)
            ->withHeaders(array_filter(['X-Store-Id' => $this->storeA->id, 'X-App-Version' => $version]))
            ->postJson('/api/v1/app/sync/pull', ['last_synced' => []]);

        $this->assertSame([$mine['id']], collect($pull(null)->json('changes.inventory_units'))->pluck('id')->all());
        $rows = collect($pull('0.0.43')->json('changes.inventory_units'));
        $this->assertSame([$mine['id']], $rows->pluck('id')->all());
        $this->assertSame('verified', $rows->first()['identity_status']);
    }

    public function test_serials_that_differ_only_by_accent_or_case_are_the_same_identifier(): void
    {
        $first = $this->unitRow($this->storeA, ['imei_1' => null, 'serial_number' => 'sn-é 01']);
        $second = $this->unitRow($this->storeB, ['imei_1' => null, 'serial_number' => 'SN-E01', 'created_at' => now()->addMinute()->toIso8601String()]);

        $this->push($this->storeA, [['inventory_units', $first]])->assertOk();
        $this->push($this->storeB, [['inventory_units', $second]])->assertOk();

        $this->assertSame('SN-E01', InventoryUnit::find($first['id'])->serial_number);
        $this->assertSame('conflict', $this->identityOf($second['id']));
    }

    public function test_a_device_whose_settlement_fails_is_left_for_the_settle_sweep_which_then_verifies_it(): void
    {
        $row = $this->unitRow($this->storeA);
        $this->app->instance(\App\Services\Units\SoldTwiceIncidents::class, new class extends \App\Services\Units\SoldTwiceIncidents
        {
            public function __construct() {}

            public function check(InventoryUnit $unit): void
            {
                throw new \RuntimeException('Deadlock found when trying to get lock');
            }
        });

        $this->push($this->storeA, [['inventory_units', $row]])->assertOk();
        $this->assertNull($this->identityOf($row['id']));

        $this->app->forgetInstance(\App\Services\Units\SoldTwiceIncidents::class);
        $this->app->forgetInstance(\App\Services\Units\UnitIdentityService::class);
        $this->artisan('inventory-units:settle')->assertSuccessful();

        $this->assertSame('verified', $this->identityOf($row['id']));
    }
}
