<?php

namespace Tests\Feature\Units;

use App\Mail\AdminNotification;
use App\Models\ActivityLog;
use App\Models\InventoryUnit;
use App\Models\InventoryUnitConflict;
use App\Models\Notification;
use Illuminate\Support\Facades\Mail;
use Illuminate\Testing\TestResponse;

class UnitConflictEndpointsTest extends UnitSyncTestCase
{
    private function api(string $method, string $path, array $body = [], $as = null): TestResponse
    {
        return $this->flushHeaders()->actingAs($as ?? $this->owner)
            ->withHeaders(['X-Store-Id' => $this->storeA->id, 'X-Device-Id' => 'DRX-T', 'X-Device-Label' => 'Front till', 'X-App-Version' => '0.0.43'])
            ->json($method, '/api/v1/app/inventory-units/'.$path, $body);
    }

    private function conflictOn(array $overrides): array
    {
        $first = $this->unitRow($this->storeA, $overrides);
        $second = $this->unitRow($this->storeB, array_merge($overrides, ['created_at' => now()->addMinute()->toIso8601String()]));
        $this->push($this->storeA, [['inventory_units', $first]]);
        $this->push($this->storeB, [['inventory_units', $second]]);

        return [$first['id'], $second['id'], InventoryUnitConflict::whereNull('resolved_at')->sole()];
    }

    public function test_the_conflict_list_names_both_devices_with_their_branches(): void
    {
        [$holder, $challenger] = $this->conflictOn([]);

        $list = $this->api('GET', 'conflicts')->assertOk()->json('conflicts');

        $this->assertCount(1, $list);
        $this->assertSame([$holder, 'A'], [$list[0]['holder']['id'], $list[0]['holder']['store_name']]);
        $this->assertSame([$challenger, 'B'], [$list[0]['conflicting']['id'], $list[0]['conflicting']['store_name']]);
    }

    public function test_a_serial_conflict_can_be_recorded_as_different_devices_by_adjust_stock_counts_only(): void
    {
        [, $challenger, $conflict] = $this->conflictOn(['imei_1' => null, 'serial_number' => 'ab 123']);
        $cashier = $this->staff('sales_staff', ['process_sales']);
        $specialist = $this->staff('specialist', ['adjust_stock_counts']);

        $this->api('POST', "conflicts/{$conflict->id}/resolve", ['note' => 'two brands'], $cashier)->assertStatus(403);
        $this->api('POST', "conflicts/{$conflict->id}/resolve", [], $specialist)->assertStatus(422);
        $this->api('POST', "conflicts/{$conflict->id}/resolve", ['note' => 'Samsung and LG share this short serial'], $specialist)->assertOk();

        $this->assertSame('distinct_devices', $conflict->refresh()->resolution);
        $this->assertSame('verified', InventoryUnit::find($challenger)->identity_status);
        $this->assertSame(1, ActivityLog::where('action', 'INVENTORY_UNIT_SERIAL_DISTINCT')->count());
        $this->push($this->storeB, [['inventory_units', ['id' => $challenger, 'notes' => 'resent']]], null, 'UPDATE');
        $this->assertSame(0, InventoryUnitConflict::whereNull('resolved_at')->count());
        $this->api('POST', "conflicts/{$conflict->id}/resolve", ['note' => 'again please'], $specialist)->assertStatus(409);
    }

    public function test_an_imei_conflict_is_not_resolvable_as_different_devices(): void
    {
        [, , $conflict] = $this->conflictOn([]);

        $this->api('POST', "conflicts/{$conflict->id}/resolve", ['note' => 'surely different'])->assertStatus(422)->assertJsonPath('code', 'imei_needs_override');
        $this->assertNull($conflict->refresh()->resolved_at);
    }

    public function test_the_imei_override_is_owner_only_needs_a_reason_and_keeps_a_snapshot(): void
    {
        [$holder, $challenger, $conflict] = $this->conflictOn([]);
        $manager = $this->staff('manager', ['adjust_stock_counts', 'manage_online_store']);

        $this->api('POST', "conflicts/{$conflict->id}/override", ['reason' => 'grey market stock with a cloned imei'], $manager)->assertStatus(403);
        $this->api('POST', "conflicts/{$conflict->id}/override", ['reason' => 'too short'])->assertStatus(422);
        $this->api('POST', "conflicts/{$conflict->id}/override", ['reason' => 'grey market stock with a cloned imei'])->assertOk();

        $conflict->refresh();
        $this->assertSame('imei_override', $conflict->resolution);
        $this->assertSame([$holder, $challenger], array_column($conflict->override_snapshot, 'id'));
        $this->assertSame('verified', InventoryUnit::find($challenger)->identity_status);
        $this->assertSame(1, Notification::where('title', 'IMEI exception recorded')->where('user_id', $manager->id)->count());
        $this->assertSame(1, ActivityLog::where('action', 'INVENTORY_UNIT_IMEI_OVERRIDE')->count());
    }

    public function test_lookup_finds_a_live_registration_at_another_branch_only(): void
    {
        $here = $this->unitRow($this->storeA);
        $there = $this->unitRow($this->storeB, ['imei_1' => '356938035643809']);
        $this->push($this->storeA, [['inventory_units', $here]]);
        $this->push($this->storeB, [['inventory_units', $there]]);

        $this->assertSame([], $this->api('GET', 'lookup?value=490154203237518')->json('units'));
        $found = $this->api('GET', 'lookup?value=3569 3803 5643 809')->json('units');
        $this->assertSame([$there['id'], 'B'], [$found[0]['id'], $found[0]['store_name']]);

        $this->push($this->storeB, [['stock_movements', $this->movementRow($this->storeB, $there['id'], -1)]]);
        $this->assertSame([], $this->api('GET', 'lookup?value=356938035643809')->json('units'));
    }

    public function test_sold_twice_emails_stop_at_ten_a_day_and_the_rest_go_in_one_summary(): void
    {
        Mail::fake();
        $this->storeA->forceFill(['device_alert_emails' => null])->save();
        for ($i = 0; $i < 12; $i++) {
            $unit = $this->unitRow($this->storeA, ['imei_1' => str_pad((string) (100000000000000 + $i), 15, '0', STR_PAD_LEFT)]);
            $this->push($this->storeA, [['inventory_units', $unit]]);
            $this->push($this->storeA, [['stock_movements', $this->movementRow($this->storeA, $unit['id'], -2)]]);
        }

        Mail::assertQueued(AdminNotification::class, 10);
        $this->artisan('inventory-units:sold-twice-summary')->assertSuccessful();
        Mail::assertQueued(AdminNotification::class, 11);
        Mail::assertQueued(AdminNotification::class, fn ($m) => $m->subjectLine === 'Devices sold twice today' && str_contains($m->messageText, '2 more devices'));
    }

    public function test_the_off_setting_sends_no_email(): void
    {
        Mail::fake();
        $this->storeA->forceFill(['device_alert_emails' => 'off'])->save();
        $unit = $this->unitRow($this->storeA);
        $this->push($this->storeA, [['inventory_units', $unit]]);
        $this->push($this->storeA, [['stock_movements', $this->movementRow($this->storeA, $unit['id'], -2)]]);

        Mail::assertNotQueued(AdminNotification::class);
        Mail::assertNotSent(AdminNotification::class);
        $this->assertSame(1, Notification::where('title', 'Device sold twice')->count());
    }

    public function test_purging_a_store_removes_its_device_claims_and_conflicts_but_keeps_the_other_branchs_devices(): void
    {
        $storeC = \App\Models\Store::create(['user_id' => $this->owner->id, 'name' => 'C', 'store_slug' => 'c-purge', 'device_id' => 'WEB-CP']);
        $mine = InventoryUnit::create(['store_id' => $storeC->id, 'product_id' => $this->phoneA->id, 'imei_1' => '490154203237518']);
        $mine->forceFill(['created_at' => now()->subDay()])->save();
        $theirs = InventoryUnit::create(['store_id' => $this->storeB->id, 'product_id' => $this->phoneB->id, 'imei_1' => '490154203237518']);
        app(\App\Services\Units\UnitIdentityService::class)->settleUnits([$mine->id, $theirs->id]);
        $this->assertSame(1, InventoryUnitConflict::count());
        $this->assertSame('conflict', $theirs->refresh()->identity_status);
        $admin = \App\Models\User::create(['first_name' => 'Ad', 'last_name' => 'Min', 'email' => 'admin-purge@dumosrx.com', 'password' => bcrypt('x'), 'role' => 'super_admin']);

        $removed = app(\App\Services\Admin\AdminStoreDeletionService::class)->purgeStore($storeC->id, $admin);

        $this->assertSame(1, $removed['inventory_unit_conflicts']);
        $this->assertNull(InventoryUnit::withTrashed()->find($mine->id));
        $this->assertNotNull(InventoryUnit::find($theirs->id));
        $this->assertSame(0, InventoryUnitConflict::count());
        $this->assertSame(0, \Illuminate\Support\Facades\DB::table('inventory_unit_identifiers')->where('holder_unit_id', $mine->id)->count());
        $theirs->refresh();
        $this->assertSame(['verified', null], [$theirs->identity_status, $theirs->identity_conflict_id]);
        $this->assertSame($theirs->id, \Illuminate\Support\Facades\DB::table('inventory_unit_identifiers')->where('value', '490154203237518')->value('holder_unit_id'));
    }
}
