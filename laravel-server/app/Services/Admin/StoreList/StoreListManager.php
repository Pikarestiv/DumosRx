<?php

namespace App\Services\Admin\StoreList;

use App\Models\Store;
use App\Models\SystemConfig;
use App\Models\User;
use Illuminate\Database\Eloquent\Builder;

final class StoreListManager
{
    public const NONE = 'none';

    private const EFFECTIVE_MANAGER = '(SELECT COALESCE(managers.id, referrers.id, ?) FROM users AS owners
        LEFT JOIN users AS managers ON managers.id = owners.account_manager_id AND managers.deleted_at IS NULL
        LEFT JOIN users AS referrers ON referrers.id = owners.registered_by_id AND referrers.deleted_at IS NULL
        WHERE owners.id = stores.user_id AND owners.deleted_at IS NULL)';

    /** @param Builder<Store> $query */
    public static function filter(Builder $query, string $manager): void
    {
        $default = self::defaultManagerId();

        if ($manager === self::NONE) {
            $query->whereRaw(self::EFFECTIVE_MANAGER.' IS NULL', [$default]);

            return;
        }

        $query->whereRaw(self::EFFECTIVE_MANAGER.' = ?', [$default, $manager]);
    }

    private static function defaultManagerId(): ?string
    {
        $defaultId = SystemConfig::getVal('default_account_manager_id');

        return $defaultId ? User::whereKey($defaultId)->value('id') : null;
    }
}
