<?php

namespace App\Services\Admin\Users;

use App\Models\User;
use App\Services\Admin\AdminUserService;
use App\Services\Admin\Filters\UserListFilters;
use App\Services\Admin\StoreList\PhoneSearch;
use Illuminate\Database\Eloquent\Builder;

final class UserListQuery
{
    public const SIGNED_IN_NEVER = 'never';

    public const SIGNED_IN_STALE = 'stale_30d';

    public const SIGNED_IN = [self::SIGNED_IN_NEVER, self::SIGNED_IN_STALE];

    public const STALE_DAYS = 30;

    /** @return Builder<User> */
    public static function filtered(UserListFilters $filters): Builder
    {
        $query = self::searched($filters);
        self::accountType($query, $filters->accountType);
        self::signedIn($query, $filters->signedIn);

        return $query;
    }

    /** @return array{owners: int, platform: ?int, everyone: int, never: int, stale_30d: int} */
    public static function counts(UserListFilters $filters, bool $withPlatform): array
    {
        $searched = self::searched($filters);
        $tab = self::accountType(clone $searched, $filters->accountType);

        return [
            'owners' => self::accountType(clone $searched, AdminUserService::ACCOUNT_TYPE_OWNERS)->count(),
            'platform' => $withPlatform ? self::accountType(clone $searched, AdminUserService::ACCOUNT_TYPE_PLATFORM)->count() : null,
            'everyone' => (clone $tab)->count(),
            'never' => self::signedIn(clone $tab, self::SIGNED_IN_NEVER)->count(),
            'stale_30d' => self::signedIn(clone $tab, self::SIGNED_IN_STALE)->count(),
        ];
    }

    /** @return Builder<User> */
    public static function searched(UserListFilters $filters): Builder
    {
        $query = User::query();

        if ($filters->storeId) {
            $query->where(function ($q) use ($filters) {
                $q->where('users.store_id', $filters->storeId)
                    ->orWhereHas('stores', fn ($sq) => $sq->where('stores.id', $filters->storeId));
            });
        }

        if ($filters->search) {
            self::search($query, $filters->search);
        }

        if ($filters->role && $filters->role !== 'all') {
            $query->where('users.role', $filters->role);
        }

        return $query;
    }

    /**
     * @param  Builder<User>  $query
     * @return Builder<User>
     */
    public static function accountType(Builder $query, ?string $accountType): Builder
    {
        return match ($accountType) {
            AdminUserService::ACCOUNT_TYPE_OWNERS => $query->whereHas('stores'),
            AdminUserService::ACCOUNT_TYPE_STAFF => $query->whereNotNull('users.store_id')->whereDoesntHave('stores'),
            AdminUserService::ACCOUNT_TYPE_PLATFORM => self::platform($query),
            default => $query,
        };
    }

    /**
     * @param  Builder<User>  $query
     * @return Builder<User>
     */
    public static function signedIn(Builder $query, ?string $signedIn): Builder
    {
        return match ($signedIn) {
            self::SIGNED_IN_NEVER => $query->whereNull('users.last_login_at'),
            self::SIGNED_IN_STALE => $query->where('users.last_login_at', '<', now()->subDays(self::STALE_DAYS)),
            default => $query,
        };
    }

    /**
     * @param  Builder<User>  $query
     * @return Builder<User>
     */
    private static function platform(Builder $query): Builder
    {
        $slugs = AdminUserService::platformRoleSlugs();

        return $query->whereNull('users.store_id')
            ->whereDoesntHave('stores')
            ->where(fn ($q) => $q->whereIn('users.role', $slugs)
                ->orWhereHas('userRole', fn ($rq) => $rq->whereIn('slug', $slugs)));
    }

    /** @param Builder<User> $query */
    private static function search(Builder $query, string $term): void
    {
        $like = "%{$term}%";
        $digits = PhoneSearch::digits($term);

        $query->where(function ($q) use ($like, $digits) {
            $q->where('users.first_name', 'like', $like)
                ->orWhere('users.last_name', 'like', $like)
                ->orWhere('users.email', 'like', $like)
                ->orWhere('users.id', 'like', $like)
                ->orWhereHas('stores', fn ($sq) => $sq->where('stores.name', 'like', $like));

            if ($digits !== null) {
                $q->orWhereRaw(PhoneSearch::digitsSql('users.phone').' LIKE ?', ["%{$digits}%"]);
            }
        });
    }
}
