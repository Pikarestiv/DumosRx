<?php

namespace Tests\Feature\OnlineOrders;

use App\Models\User;

class OnlineOrderActingUserTest extends OnlineOrderTestCase
{
    private function asToken(User $token, ?User $acting, string $method, string $path, array $body = [])
    {
        return $this->flushHeaders()->actingAs($token)
            ->withHeaders(array_filter(['X-Store-Id' => $this->store->id, 'X-Device-Id' => 'DRX-T', 'X-Device-Label' => 'Till', 'X-Acting-User-Id' => $acting?->id]))
            ->json($method, '/api/v1/app/'.$path, $body);
    }

    public function test_a_staff_token_naming_the_owner_keeps_only_its_own_powers(): void
    {
        $order = $this->order();
        $this->claim($order)->assertOk();

        $this->asToken($this->cashier, $this->owner, 'POST', "online-orders/{$order->id}/claim/takeover")->assertStatus(403);
        $this->asToken($this->cashier, $this->owner, 'POST', "online-orders/{$order->id}/cancel")->assertStatus(403);

        $fresh = $this->order();
        $this->asToken($this->cashier, $this->owner, 'POST', "online-orders/{$fresh->id}/claim")->assertOk();
        $this->assertSame($this->cashier->id, $fresh->refresh()->claimed_by_user_id);
    }

    public function test_the_shared_till_account_acting_as_staff_works_and_is_limited_to_that_staff_members_powers(): void
    {
        $order = $this->order();
        $this->claim($order)->assertOk();

        $this->asToken($this->owner, $this->cashier, 'POST', "online-orders/{$order->id}/claim/takeover")->assertStatus(403);
        $this->asToken($this->owner, $this->manager, 'POST', "online-orders/{$order->id}/claim/takeover")->assertOk();
        $this->assertSame($this->manager->id, $order->refresh()->claimed_by_user_id);
    }

    public function test_a_staff_token_naming_the_owner_cannot_record_an_imei_exception(): void
    {
        $this->asToken($this->manager, $this->owner, 'POST', 'inventory-units/conflicts/'.\Illuminate\Support\Str::uuid().'/override', ['reason' => 'grey market stock with a cloned imei'])
            ->assertStatus(403)->assertJsonPath('code', 'owner_only');
    }
}
