<?php

namespace App\Services\OnlineOrders;

use App\Exceptions\OnlineOrderRefusal;
use App\Models\OnlineOrder;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * The single-holder fulfilment lease (online-order design 5.4, 5.5 and 5.7). Every call locks the
 * order row, and liveness is computed from claim_expires_at on read, so nothing needs a cleanup job.
 */
class OnlineOrderClaimService
{
    public function claim(string $storeId, string $orderId, OnlineOrderActor $actor, bool $takeover = false): OnlineOrder
    {
        $deviceId = $actor->requireDevice();

        return DB::transaction(function () use ($storeId, $orderId, $actor, $deviceId, $takeover) {
            $order = $this->lock($storeId, $orderId);
            $this->assertPending($order);

            if ($order->sale_recorded_at !== null) {
                throw new OnlineOrderRefusal('sale_exists', 'A sale for this order already reached the cloud from another till. Ask a manager to check it before fulfilling.');
            }

            $previousHolder = $order->hasLiveClaim() ? $order->claimed_by_user_id : null;
            $sameHolder = $order->claimed_by_user_id === $actor->user->id && $order->claimed_device_id === $deviceId;
            if ($previousHolder !== null && ! $sameHolder && ! $takeover) {
                throw new OnlineOrderRefusal('claimed', $this->heldMessage($order), 409, ['holder' => OnlineOrderAudit::holder($order)]);
            }

            $now = now();
            $order->forceFill([
                'claim_token' => (string) Str::uuid(),
                'claimed_at' => $now,
                'claim_expires_at' => $now->copy()->addSeconds(OnlineOrder::CLAIM_LEASE_SECONDS),
                'claimed_by_user_id' => $actor->user->id,
                'claimed_device_id' => $deviceId,
                'claimed_device_label' => $actor->deviceLabel,
                'fulfilment_sale_id' => $order->fulfilment_sale_id ?? (string) Str::uuid(),
            ])->save();

            OnlineOrderAudit::log($takeover ? 'ONLINE_ORDER_CLAIM_TAKEN_OVER' : 'ONLINE_ORDER_CLAIMED', $order, $actor, [
                'previous_holder_user_id' => $previousHolder,
            ]);

            return $order;
        });
    }

    public function renew(string $storeId, string $orderId, string $token): OnlineOrder
    {
        return DB::transaction(function () use ($storeId, $orderId, $token) {
            $order = $this->lock($storeId, $orderId);
            $this->assertPending($order);
            $this->assertToken($order, $token);

            $holdEnds = $order->holdEndsAt();
            if ($holdEnds->lte($order->claim_expires_at)) {
                throw new OnlineOrderRefusal('claim_hold_limit', 'This order has been held for 30 minutes. Claim it again to continue.');
            }

            $order->claim_expires_at = now()->addSeconds(OnlineOrder::CLAIM_LEASE_SECONDS)->min($holdEnds);
            $order->save();

            return $order;
        });
    }

    public function release(string $storeId, string $orderId, string $token, OnlineOrderActor $actor): void
    {
        DB::transaction(function () use ($storeId, $orderId, $token, $actor) {
            $order = $this->lock($storeId, $orderId);
            if ($order->claim_token === null || ! hash_equals($order->claim_token, $token)) {
                return;
            }
            $order->clearClaim();
            $order->save();
            OnlineOrderAudit::log('ONLINE_ORDER_CLAIM_RELEASED', $order, $actor);
        });
    }

    public function lock(string $storeId, string $orderId): OnlineOrder
    {
        return OnlineOrder::where('store_id', $storeId)->where('id', $orderId)->lockForUpdate()->firstOrFail();
    }

    public function assertPending(OnlineOrder $order): void
    {
        if ($order->order_status === 'pending') {
            return;
        }

        $by = $order->fulfilled_by_user_id ? User::whereKey($order->fulfilled_by_user_id)->first()?->name : null;
        throw new OnlineOrderRefusal('not_pending', "This order is already {$order->order_status}.", 409, [
            'order_status' => $order->order_status,
            'fulfilled_by' => $by,
            'fulfilled_device_label' => $order->fulfilled_device_label ?: null,
            'fulfilled_at' => $order->fulfilled_at?->toIso8601String(),
        ]);
    }

    public function assertToken(OnlineOrder $order, string $token): void
    {
        if ($order->claim_token === null || ! hash_equals($order->claim_token, $token)) {
            throw new OnlineOrderRefusal('claim_lost', 'Someone else now holds this order. Nothing has been recorded.', 409, [
                'holder' => $order->hasLiveClaim() ? OnlineOrderAudit::holder($order) : null,
            ]);
        }

        if (! $order->hasLiveClaim()) {
            throw new OnlineOrderRefusal('claim_expired', 'Your hold on this order lapsed. Nothing has been recorded.');
        }
    }

    private function heldMessage(OnlineOrder $order): string
    {
        $holder = OnlineOrderAudit::holder($order);

        return trim(($holder['user_name'] ?? 'Someone')." is handling this on {$holder['device_label']}.");
    }
}
