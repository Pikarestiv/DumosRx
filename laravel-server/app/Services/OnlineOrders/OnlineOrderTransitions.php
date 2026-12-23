<?php

namespace App\Services\OnlineOrders;

use App\Exceptions\OnlineOrderRefusal;
use App\Models\Notification;
use App\Models\OnlineOrder;
use App\Models\Store;
use App\Models\User;
use App\Services\Payment\PaymentService;
use App\Services\Storefront\StorefrontOrderNotifier;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/**
 * Pending-only transitions committed under a row lock before any provider call (A-82), plus the
 * refund-or-flag and notification side effects that follow a cancel.
 */
class OnlineOrderTransitions
{
    public function __construct(
        private readonly PaymentService $paymentService,
        private readonly StorefrontOrderNotifier $notifier,
    ) {}

    /** @return array{0: OnlineOrder, 1: bool} */
    public function commit(string $storeId, string $id, array $validated, ?OnlineOrderActor $actor = null, ?string $claimToken = null): array
    {
        return DB::transaction(function () use ($storeId, $id, $validated, $actor, $claimToken) {
            $order = OnlineOrder::where('store_id', $storeId)->where('id', $id)->lockForUpdate()->firstOrFail();

            if ($order->order_status !== 'pending') {
                return [$order, false];
            }

            if ($order->hasLiveClaim() && ($claimToken === null || ! hash_equals($order->claim_token, $claimToken))) {
                $holder = OnlineOrderAudit::holder($order);
                throw new OnlineOrderRefusal('claimed', ($holder['user_name'] ?? 'Someone')." is handling this on {$holder['device_label']}.", 409, ['holder' => $holder]);
            }

            $order->order_status = $validated['status'];
            if ($validated['status'] === 'cancelled') {
                $order->cancel_reason = 'store';
            }
            if ($validated['status'] === 'fulfilled' && ($validated['payment_confirmed'] ?? false)) {
                $order->payment_status = 'paid';
            }
            if ($validated['status'] === 'fulfilled' && $actor && OnlineOrderColumns::exist()) {
                $order->forceFill([
                    'fulfilled_at' => now(),
                    'fulfilled_by_user_id' => $actor->user->id,
                    'fulfilled_device_id' => $actor->deviceId,
                    'fulfilled_device_label' => $actor->deviceLabel,
                ]);
            }
            if (OnlineOrderColumns::exist()) {
                $order->clearClaim();
            }
            $order->save();
            if ($validated['status'] === 'cancelled' && \App\Services\Units\UnitAvailability::enabled()) {
                ReservationConflicts::closeForOrder($order->id, $actor);
            }

            return [$order, true];
        });
    }

    public function afterCancel(OnlineOrder $order, string $storeId): void
    {
        if ($order->payment_status === 'paid') {
            $this->refundOrFlag($order, $storeId);
        }
        $this->notifier->cancelled($order->refresh(), $order->store);
    }

    public function markNotificationsRead(OnlineOrder $order, ?string $userId = null): void
    {
        $query = Notification::where('type', 'online_order');
        if ($userId !== null) {
            $query->where('user_id', $userId);
        } else {
            $query->whereIn('user_id', $this->storeUserIds($order->store_id));
        }

        $query->where(function ($q) use ($order) {
            $q->where('message', 'like', "%Order #{$order->id}%");
            if (OnlineOrderColumns::notificationColumnsExist()) {
                $q->orWhere('online_order_id', $order->id);
            }
        })->update(['is_read' => true]);
    }

    private function refundOrFlag(OnlineOrder $order, string $storeId): void
    {
        if ($order->payment_method === 'paystack' && $order->paystack_reference) {
            $result = $this->paymentService->refundTransaction($order->paystack_reference, 'paystack');

            if ($result['success']) {
                DB::transaction(fn () => $order->update(['payment_status' => 'refunded']));

                if (! ($result['already_refunded'] ?? false)) {
                    $this->notifyStore($order, $storeId, 'Refunded', "Online order #{$order->id} ({$order->total_amount}) was refunded to {$order->customer_name}.");
                }

                return;
            }

            Log::warning('Paystack refund failed for cancelled online order', [
                'online_order_id' => $order->id,
                'paystack_reference' => $order->paystack_reference,
                'message' => $result['message'],
            ]);
        }

        Log::warning('Cancelled online order requires a refund', [
            'online_order_id' => $order->id,
            'store_id' => $storeId,
            'payment_method' => $order->payment_method,
            'paystack_reference' => $order->paystack_reference,
            'total_amount' => (string) $order->total_amount,
        ]);

        $this->notifyStore($order, $storeId, 'Refund required', "Cancelled online order #{$order->id} was already paid ({$order->total_amount}). Refund {$order->customer_name} manually.");
    }

    private function notifyStore(OnlineOrder $order, string $storeId, string $title, string $message): void
    {
        Notification::bulkCreateFor($this->storeUserIds($storeId), array_merge([
            'title' => $title,
            'message' => $message,
            'type' => 'online_order',
        ], OnlineOrderColumns::notificationColumnsExist() ? ['store_id' => $storeId, 'online_order_id' => $order->id] : []));
    }

    private function storeUserIds(string $storeId)
    {
        return User::where('store_id', $storeId)
            ->orWhereIn('id', Store::where('id', $storeId)->select('user_id'))
            ->pluck('id');
    }
}
