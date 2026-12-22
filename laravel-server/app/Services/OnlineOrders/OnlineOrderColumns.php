<?php

namespace App\Services\OnlineOrders;

use Illuminate\Support\Facades\Schema;

/** Lets code shared with old paths run before the claim migration (rollout step 0). */
final class OnlineOrderColumns
{
    private static ?bool $claims = null;

    private static ?bool $notifications = null;

    public static function exist(): bool
    {
        return self::$claims ??= Schema::hasColumn('online_orders', 'claim_token');
    }

    public static function notificationColumnsExist(): bool
    {
        return self::$notifications ??= Schema::hasColumn('notifications', 'online_order_id');
    }

    public static function forget(): void
    {
        self::$claims = null;
        self::$notifications = null;
    }
}
