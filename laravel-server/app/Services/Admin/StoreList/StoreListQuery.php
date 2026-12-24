<?php

namespace App\Services\Admin\StoreList;

use App\Models\Store;
use App\Services\Admin\Filters\StoreListFilters;
use App\Services\Admin\StoreStatus\StoreStatusListFields;
use App\Services\Admin\Support\ListSortResolver;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;

final class StoreListQuery
{
    /** @return Builder<Store> */
    public static function filtered(StoreListFilters $filters): Builder
    {
        $query = Store::query();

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

        if ($filters->search) {
            self::search($query, $filters->search);
        }

        if ($filters->status && $filters->status !== 'all') {
            $query->whereRaw('LOWER(COALESCE(stores.status, ?)) = ?', ['', strtolower($filters->status)]);
        }

        if ($filters->plan && $filters->plan !== 'all') {
            $query->whereHas('user.subscriptions', function ($sq) use ($filters) {
                $sq->where('status', 'active')
                    ->where('end_date', '>', now())
                    ->where('plan_name', $filters->plan);
            });
        }

        return $query;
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

    public static function ownerStoreCount(): \Illuminate\Database\Query\Builder
    {
        return DB::table('stores as owner_stores')
            ->selectRaw('COUNT(*)')
            ->whereColumn('owner_stores.user_id', 'stores.user_id')
            ->whereNull('owner_stores.deleted_at');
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
