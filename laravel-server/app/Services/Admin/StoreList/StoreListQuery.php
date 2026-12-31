<?php

namespace App\Services\Admin\StoreList;

use App\Models\Store;
use App\Services\Admin\Filters\StoreListFilters;
use App\Services\Admin\StoreStatus\StoreStatusListFields;
use App\Services\Admin\Support\ListSortResolver;
use Closure;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Query\Builder as QueryBuilder;
use Illuminate\Support\Facades\DB;

final class StoreListQuery
{
    /** @return Builder<Store> */
    public static function filtered(StoreListFilters $filters, bool $withTab = true, bool $withOperatingStatus = true): Builder
    {
        $query = Store::query();

        if (! $withTab) {
            $query->withTrashed();
        } elseif ($filters->tab !== null) {
            self::tab($query->withTrashed(), $filters->tab);
        } else {
            self::legacyScope($query, $filters);
        }

        if ($filters->search) {
            self::search($query, $filters->search);
        }

        if ($filters->status && $filters->status !== 'all') {
            $query->whereRaw('LOWER(COALESCE(stores.status, ?)) = ?', ['', strtolower($filters->status)]);
        }

        if ($filters->plan && $filters->plan !== 'all') {
            self::plan($query, $filters->plan);
        }

        if ($withOperatingStatus && $filters->operatingStatus !== null) {
            self::operatingStatus($query, $filters->operatingStatus);
        }

        if ($filters->manager !== null) {
            StoreListManager::filter($query, $filters->manager);
        }

        return $query;
    }

    /**
     * @param  Builder<Store>  $query  without the soft-delete scope
     * @return Builder<Store>
     */
    public static function tab(Builder $query, string $tab): Builder
    {
        if ($tab === 'archived') {
            return $query->whereNotNull('stores.deleted_at');
        }

        $query->whereNull('stores.deleted_at')->where('stores.is_demo', $tab === 'test');

        return match ($tab) {
            'need_you' => self::whereSnapshot(self::notSuspended($query), fn ($snapshot) => $snapshot->where('needs_rank', '<=', 3)),
            'trial' => StoreStatusListFields::hasListColumns()
                ? self::whereSnapshot($query, fn ($snapshot) => $snapshot->where('plan_state', 'trialing'))
                : $query->whereRaw('1 = 0'),
            default => $query,
        };
    }

    /** @param Builder<Store> $query */
    public static function sort(Builder $query, StoreListFilters $filters): void
    {
        $sortColumns = ListSortResolver::storeColumns($filters->sort);

        if ($filters->sort === StoreStatusListFields::SORT) {
            StoreStatusListFields::orderByNeedsYou($query);
        } elseif ($sortColumns === []) {
            $query->latest()->orderBy('stores.id');
        } else {
            $direction = ListSortResolver::direction($filters->direction);
            foreach ($sortColumns as $column) {
                $query->orderBy($column, $direction);
            }
            $query->orderBy('stores.id');
        }
    }

    public static function ownerStoreCount(): QueryBuilder
    {
        return DB::table('stores as owner_stores')
            ->selectRaw('COUNT(*)')
            ->whereColumn('owner_stores.user_id', 'stores.user_id')
            ->whereNull('owner_stores.deleted_at');
    }

    /** @param Builder<Store> $query */
    private static function legacyScope(Builder $query, StoreListFilters $filters): void
    {
        if ($filters->archived === 'only') {
            $query->onlyTrashed();
        } elseif ($filters->archived === 'all') {
            $query->withTrashed();
        }

        if ($filters->demo === 'only') {
            $query->where('stores.is_demo', true);
        } elseif ($filters->demo === 'exclude') {
            $query->where('stores.is_demo', false);
        }
    }

    /** @param Builder<Store> $query */
    private static function plan(Builder $query, string $plan): void
    {
        if (StoreStatusListFields::hasListColumns()) {
            self::whereSnapshot($query, fn ($snapshot) => $snapshot->where('plan_name', $plan));

            return;
        }

        $query->whereHas('user.subscriptions', function ($sq) use ($plan) {
            $sq->where('status', 'active')
                ->where('end_date', '>', now())
                ->where('plan_name', $plan);
        });
    }

    /** @param Builder<Store> $query */
    private static function operatingStatus(Builder $query, string $status): void
    {
        if ($status === StoreListFilters::SUSPENDED) {
            $query->whereRaw('LOWER(COALESCE(stores.status, ?)) = ?', ['', StoreListFilters::SUSPENDED]);

            return;
        }

        self::whereSnapshot(self::notSuspended($query), fn ($snapshot) => $snapshot->where('operating_status', $status));
    }

    /**
     * @param  Builder<Store>  $query
     * @return Builder<Store>
     */
    private static function notSuspended(Builder $query): Builder
    {
        return $query->whereRaw('NOT (LOWER(COALESCE(stores.status, ?)) = ?)', ['', StoreListFilters::SUSPENDED]);
    }

    /**
     * @param  Builder<Store>  $query
     * @param  Closure(QueryBuilder): mixed  $condition
     * @return Builder<Store>
     */
    private static function whereSnapshot(Builder $query, Closure $condition): Builder
    {
        if (! StoreStatusListFields::available()) {
            return $query->whereRaw('1 = 0');
        }

        return $query->whereExists(function (QueryBuilder $snapshot) use ($condition) {
            $snapshot->selectRaw('1')->from('store_status_snapshots')->whereColumn('store_status_snapshots.store_id', 'stores.id');
            $condition($snapshot);
        });
    }

    /** @param Builder<Store> $query */
    private static function search(Builder $query, string $term): void
    {
        $like = "%{$term}%";
        $digits = PhoneSearch::digits($term);

        $query->where(function ($q) use ($like, $digits) {
            $q->where('stores.name', 'like', $like)
                ->orWhere('stores.id', 'like', $like)
                ->orWhere('stores.device_id', 'like', $like)
                ->orWhere('stores.location', 'like', $like)
                ->orWhere('stores.address', 'like', $like)
                ->orWhereExists(fn ($devices) => $devices->selectRaw('1')->from('user_devices')
                    ->whereColumn('user_devices.store_id', 'stores.id')
                    ->where('user_devices.device_id', 'like', $like))
                ->orWhereHas('user', function ($uq) use ($like) {
                    $uq->where('first_name', 'like', $like)
                        ->orWhere('last_name', 'like', $like)
                        ->orWhere('email', 'like', $like);
                });

            if ($digits !== null) {
                $phone = "%{$digits}%";
                $q->orWhereRaw(PhoneSearch::digitsSql('stores.phone').' LIKE ?', [$phone])
                    ->orWhereHas('user', fn ($uq) => $uq->whereRaw(PhoneSearch::digitsSql('users.phone').' LIKE ?', [$phone]));
            }
        });
    }
}
