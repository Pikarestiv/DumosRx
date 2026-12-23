<?php

namespace Tests\Feature\OnlineOrders;

use App\Models\ActivityLog;
use App\Models\OnlineOrder;

class OnlineOrderClaimTest extends OnlineOrderTestCase
{
    public function test_claim_issues_a_token_a_five_minute_lease_and_a_fixed_sale_id(): void
    {
        $order = $this->order();
        $this->travelTo(now()->startOfMinute());

        $response = $this->claim($order)->assertOk();

        $order->refresh();
        $this->assertSame($order->claim_token, $response->json('claim_token'));
        $this->assertSame($order->fulfilment_sale_id, $response->json('fulfilment_sale_id'));
        $this->assertSame(now()->addSeconds(300)->toIso8601String(), $response->json('claim_expires_at'));
        $this->assertSame(now()->addSeconds(1800)->toIso8601String(), $response->json('hold_ends_at'));
        $this->assertSame($this->cashier->id, $order->claimed_by_user_id);
        $this->assertSame('Front till', $order->claimed_device_label);
        $this->assertSame(1, ActivityLog::where('action', 'ONLINE_ORDER_CLAIMED')->where('record_id', $order->id)->count());
    }

    public function test_a_second_till_racing_for_a_live_claim_gets_claimed_with_the_holder(): void
    {
        $order = $this->order();
        $first = $this->claim($order)->assertOk();

        $second = $this->claim($order, $this->manager, 'DRX-B', 'Back till');

        $second->assertStatus(409)->assertJsonPath('code', 'claimed')
            ->assertJsonPath('holder.device_label', 'Front till')
            ->assertJsonPath('holder.user_name', $this->cashier->name);
        $this->assertSame($first->json('claim_token'), $order->refresh()->claim_token);
    }

    public function test_a_lapsed_claim_can_be_taken_by_another_till_and_the_old_token_dies(): void
    {
        $order = $this->order();
        $old = $this->claim($order)->json('claim_token');
        $saleId = $order->refresh()->fulfilment_sale_id;

        $this->travel(301)->seconds();
        $this->claim($order, $this->manager, 'DRX-B', 'Back till')->assertOk();

        $this->act("{$order->id}/claim/renew", ['claim_token' => $old])->assertStatus(409)->assertJsonPath('code', 'claim_lost');
        $this->assertSame($saleId, $order->refresh()->fulfilment_sale_id);
    }

    public function test_same_holder_reclaim_issues_a_new_token_and_kills_the_old_one(): void
    {
        $order = $this->order();
        $old = $this->claim($order)->json('claim_token');

        $new = $this->claim($order)->assertOk()->json('claim_token');

        $this->assertNotSame($old, $new);
        $this->act("{$order->id}/complete", ['claim_token' => $old, 'snapshot' => $this->snapshot($order)])
            ->assertStatus(409)->assertJsonPath('code', 'claim_lost');
    }

    public function test_renew_extends_by_five_minutes_and_stops_at_the_thirty_minute_cap(): void
    {
        $order = $this->order();
        $this->travelTo(now()->startOfMinute());
        $token = $this->claim($order)->json('claim_token');

        $this->travel(240)->seconds();
        $this->act("{$order->id}/claim/renew", ['claim_token' => $token])->assertOk()
            ->assertJsonPath('claim_expires_at', now()->addSeconds(300)->toIso8601String());

        for ($i = 0; $i < 6; $i++) {
            $this->travel(240)->seconds();
            $this->act("{$order->id}/claim/renew", ['claim_token' => $token])->assertOk();
        }
        $this->assertSame(0, (int) $order->refresh()->claim_expires_at->diffInSeconds($order->holdEndsAt()));

        $this->act("{$order->id}/claim/renew", ['claim_token' => $token])->assertStatus(409)->assertJsonPath('code', 'claim_hold_limit');
    }

    public function test_renew_after_expiry_never_revives_the_token(): void
    {
        $order = $this->order();
        $token = $this->claim($order)->json('claim_token');

        $this->travel(301)->seconds();

        $this->act("{$order->id}/claim/renew", ['claim_token' => $token])->assertStatus(409)->assertJsonPath('code', 'claim_expired');
        $this->assertTrue($order->refresh()->claim_expires_at->isPast());
    }

    public function test_release_clears_only_its_own_token_and_is_idempotent(): void
    {
        $order = $this->order();
        $old = $this->claim($order)->json('claim_token');
        $this->travel(301)->seconds();
        $current = $this->claim($order, $this->manager, 'DRX-B')->json('claim_token');

        $this->act("{$order->id}/claim/release", ['claim_token' => $old])->assertOk();
        $this->assertSame($current, $order->refresh()->claim_token);

        $this->act("{$order->id}/claim/release", ['claim_token' => $current], $this->manager, 'DRX-B')->assertOk();
        $this->act("{$order->id}/claim/release", ['claim_token' => $current], $this->manager, 'DRX-B')->assertOk();
        $this->assertNull($order->refresh()->claim_token);
    }

    public function test_takeover_needs_owner_or_manage_online_store_and_kills_the_old_token(): void
    {
        $order = $this->order();
        $old = $this->claim($order)->json('claim_token');

        $this->act("{$order->id}/claim/takeover", [], $this->cashier, 'DRX-B')->assertStatus(403);
        $this->act("{$order->id}/claim/takeover", [], $this->manager, 'DRX-B')->assertOk();

        $this->act("{$order->id}/complete", ['claim_token' => $old, 'snapshot' => $this->snapshot($order)])
            ->assertStatus(409)->assertJsonPath('code', 'claim_lost');
        $log = ActivityLog::where('action', 'ONLINE_ORDER_CLAIM_TAKEN_OVER')->first();
        $this->assertSame($this->manager->id, $log->user_id);
        $this->assertSame($this->cashier->id, $log->properties['previous_holder_user_id']);
    }

    public function test_claim_refuses_a_fulfilled_order_naming_who_fulfilled_it(): void
    {
        $order = $this->order();
        $token = $this->claim($order)->json('claim_token');
        $this->act("{$order->id}/complete", ['claim_token' => $token, 'snapshot' => $this->snapshot($order)])->assertOk();

        $this->claim($order, $this->manager, 'DRX-B')->assertStatus(409)
            ->assertJsonPath('code', 'not_pending')
            ->assertJsonPath('fulfilled_by', $this->cashier->name)
            ->assertJsonPath('fulfilled_device_label', 'Front till');
    }

    public function test_claim_needs_a_device_id(): void
    {
        $order = $this->order();

        $this->flushHeaders()->actingAs($this->owner)->withHeaders(['X-Store-Id' => $this->store->id, 'X-App-Version' => '0.0.43'])
            ->postJson("/api/v1/app/online-orders/{$order->id}/claim")
            ->assertStatus(422)->assertJsonPath('code', 'device_required');
    }

    public function test_another_tenants_order_cannot_be_claimed(): void
    {
        $intruder = $this->user('intruder', 'store_owner');
        \App\Models\Store::create(['user_id' => $intruder->id, 'name' => 'Other', 'store_slug' => 'other-store', 'device_id' => 'WEB-OTHER']);
        $order = $this->order();

        $this->flushHeaders()->actingAs($intruder)->withHeaders(['X-Store-Id' => $this->store->id, 'X-Device-Id' => 'DRX-X', 'X-App-Version' => '0.0.43'])
            ->postJson("/api/v1/app/online-orders/{$order->id}/claim")->assertNotFound();
        $this->assertNull($order->refresh()->claim_token);
    }

    public function test_expiry_command_skips_an_order_with_a_live_claim(): void
    {
        config(['dumos.storefront.unpaid_hold_minutes' => ['in_store' => 1]]);
        $order = $this->order();
        OnlineOrder::whereKey($order->id)->update(['created_at' => now()->subHour()]);
        $this->claim($order)->assertOk();

        $this->artisan('storefront:expire-unpaid-orders')->assertSuccessful();
        $this->assertSame('pending', $order->refresh()->order_status);

        $this->travel(301)->seconds();
        $this->artisan('storefront:expire-unpaid-orders')->assertSuccessful();
        $this->assertSame('cancelled', $order->refresh()->order_status);
    }
}
