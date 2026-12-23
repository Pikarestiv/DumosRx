<?php

namespace App\Services\OnlineOrders;

use App\Models\ActivityLog;
use App\Models\Notification;
use App\Models\OnlineOrder;
use App\Models\Store;
use App\Models\User;
use Illuminate\Support\Collection;

final class OnlineOrderAudit
{
    public static function log(string $action, OnlineOrder $order, OnlineOrderActor $actor, array $properties = []): void
    {
        ActivityLog::create([
            'user_id' => $actor->user->id,
            'store_id' => $order->store_id,
            'action' => $action,
            'description' => "Online order #{$order->code()}",
            'table_name' => 'online_orders',
            'record_id' => $order->id,
            'properties' => array_merge([
                'online_order_id' => $order->id,
                'device_id' => $actor->deviceId,
                'device_label' => $actor->deviceLabel,
                'app_version' => $actor->appVersion,
            ], $properties),
        ]);
    }

    /** @return array{user_name: ?string, device_label: string, expires_at: ?string} */
    public static function holder(OnlineOrder $order): array
    {
        return [
            'user_name' => $order->claimed_by_user_id ? User::whereKey($order->claimed_by_user_id)->first()?->name : null,
            'device_label' => $order->claimed_device_label ?: 'Unnamed device',
            'expires_at' => $order->claim_expires_at?->toIso8601String(),
        ];
    }

    /** @return Collection<int, string> */
    public static function managerIds(Store $store): Collection
    {
        return User::where('store_id', $store->id)->get()
            ->filter(fn (User $u) => OnlineOrderActor::holds($u, 'manage_online_store'))
            ->pluck('id')
            ->push($store->user_id)
            ->unique()
            ->values();
    }

    public static function notifyManagers(Store $store, ?string $orderId, string $title, string $message): void
    {
        Notification::bulkCreateFor(self::managerIds($store), [
            'title' => $title,
            'message' => $message,
            'type' => 'online_order',
            'store_id' => $store->id,
            'online_order_id' => $orderId,
        ]);
    }
}
