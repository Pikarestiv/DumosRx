<?php

namespace App\Services\Storefront;

use App\Models\Store;
use App\Models\Storefront;
use App\Models\User;

class StorefrontPublishedSlugs
{
    public function __construct(private readonly StorefrontEntitlements $entitlements) {}

    /**
     * @return array<int, string>
     */
    public function all(): array
    {
        $candidateStores = Store::where('online_store_enabled', true)
            ->whereNotNull('store_slug')
            ->where('store_slug', '!=', '')
            ->get();

        $validUserIds = User::whereIn('id', $candidateStores->pluck('user_id')->unique())
            ->get()
            ->filter(fn (User $user) => $this->entitlements->forOwner($user)['storefront_enabled'])
            ->pluck('id')
            ->flip();

        $storeSlugs = $candidateStores
            ->filter(fn (Store $store) => ! $store->isSuspended() && isset($validUserIds[$store->user_id]))
            ->pluck('store_slug')
            ->values()
            ->all();

        $storefrontSlugs = Storefront::where('is_active', true)
            ->get()
            ->filter(function (Storefront $sf) use ($validUserIds) {
                if (! isset($validUserIds[$sf->user_id])) {
                    return false;
                }

                return Store::where('user_id', $sf->user_id)
                    ->where('online_store_enabled', true)
                    ->get()
                    ->contains(fn (Store $s) => ! $s->isSuspended());
            })
            ->pluck('slug')
            ->all();

        return array_values(array_unique(array_merge($storefrontSlugs, $storeSlugs)));
    }
}
