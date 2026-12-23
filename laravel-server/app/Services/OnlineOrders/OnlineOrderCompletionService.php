<?php

namespace App\Services\OnlineOrders;

use App\Models\OnlineOrder;
use Illuminate\Support\Facades\DB;

/**
 * `complete`: checks in the order of online-order design 5.4, so a retry after the lease lapsed
 * still replays what the server already committed. The till writes nothing before a 200.
 */
class OnlineOrderCompletionService
{
    public function __construct(
        private readonly OnlineOrderClaimService $claims,
        private readonly FulfilmentSnapshotValidator $validator,
        private readonly OnlineOrderTransitions $transitions,
        private readonly FulfilmentDeviceValidator $devices,
    ) {}

    /** @return array{order: OnlineOrder, snapshot: array, replayed: bool} */
    public function complete(string $storeId, string $orderId, string $token, bool $paymentConfirmed, mixed $snapshot, OnlineOrderActor $actor): array
    {
        $result = DB::transaction(function () use ($storeId, $orderId, $token, $paymentConfirmed, $snapshot, $actor) {
            $order = $this->claims->lock($storeId, $orderId);

            if ($order->order_status === 'fulfilled' && $order->fulfilled_claim_token !== null && hash_equals($order->fulfilled_claim_token, $token)) {
                return ['order' => $order, 'snapshot' => $order->fulfilment_snapshot, 'replayed' => true];
            }

            $this->claims->assertPending($order);
            $this->claims->assertToken($order, $token);
            $lockedUnits = $this->devices->lockUnits(FulfilmentDeviceValidator::snapshotUnitIds($snapshot));
            $order->load(['items', 'serviceItems']);
            $valid = $this->validator->validate($order, $snapshot);
            $this->devices->validate($order, $valid, $actor, $lockedUnits);
            $valid['claim_token_hash'] = hash('sha256', $token);

            $order->forceFill([
                'order_status' => 'fulfilled',
                'fulfilment_snapshot' => $valid,
                'fulfilled_at' => now(),
                'fulfilled_by_user_id' => $order->claimed_by_user_id ?? $actor->user->id,
                'fulfilled_device_id' => $order->claimed_device_id ?? $actor->deviceId,
                'fulfilled_device_label' => $order->claimed_device_label ?? $actor->deviceLabel,
                'fulfilled_claim_token' => $token,
            ]);
            if ($paymentConfirmed) {
                $order->payment_status = 'paid';
            }
            $order->clearClaim();
            $order->save();

            OnlineOrderAudit::log('ONLINE_ORDER_COMPLETED', $order, $actor, ['sale_id' => $order->fulfilment_sale_id]);
            ReservationConflicts::closeForOrder($order->id, $actor);

            return ['order' => $order, 'snapshot' => $valid, 'replayed' => false];
        }, 3);

        if (! $result['replayed']) {
            $this->transitions->markNotificationsRead($result['order']);
        }

        return $result;
    }
}
