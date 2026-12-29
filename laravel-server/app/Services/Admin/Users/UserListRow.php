<?php

namespace App\Services\Admin\Users;

use App\Models\Store;
use App\Models\User;
use App\Services\Admin\StoreList\PhoneSearch;
use App\Services\Admin\StoreList\StoreListManager;
use App\Services\Admin\StoreList\SupportLogins;
use App\Services\Admin\StoreStatus\StoreStatusListFields;
use Illuminate\Support\Collection;

final class UserListRow
{
    public const STORES_SHOWN = 3;

    /** @return array<int|string, mixed> */
    public static function eagerLoads(): array
    {
        $stores = StoreStatusListFields::available() ? 'stores.statusSnapshot' : 'stores';

        return ['store', 'employerStore', 'userRole', $stores];
    }

    /**
     * @param  Collection<int, User>  $users
     * @param  list<string>  $platformRoleSlugs
     * @return array<string, int>
     */
    public static function looksAfter(Collection $users, array $platformRoleSlugs): array
    {
        $teamIds = $users->filter(fn (User $user) => in_array($user->role, $platformRoleSlugs, true))->pluck('id')->all();

        return $teamIds === [] ? [] : StoreListManager::storeCounts($teamIds);
    }

    /**
     * @param  array{device: ?object, actor_id: ?string, platform_role_slugs: list<string>, can_delete: bool, looks_after: int}  $context
     * @return array<string, mixed>
     */
    public static function toArray(User $user, array $context): array
    {
        $device = $context['device'];
        $owned = self::ownedStores($user);

        return [
            'id' => $user->id,
            'name' => $user->first_name.' '.$user->last_name,
            'first_name' => $user->first_name,
            'last_name' => $user->last_name,
            'phone' => $user->phone,
            'email' => $user->email,
            'role' => ucwords(str_replace('_', ' ', $user->role)),
            'role_slug' => $user->role,
            'store' => $user->displayStore ? $user->displayStore->name : 'Platform Admin',
            'store_id' => $user->displayStore?->id,
            'is_store_owner' => $user->store !== null,
            'on_trial' => (bool) $user->getAttribute('on_trial'),
            'is_support_login' => SupportLogins::is($user, $context['platform_role_slugs']),
            'currency' => $user->displayStore?->currency,
            'lastActive' => $user->last_login_at ? $user->last_login_at->diffForHumans() : 'Never',
            'status' => $user->is_active ? 'Active' : 'Inactive',
            'joinedAt' => $user->created_at->format('M d, Y'),
            'last_login_at' => $user->last_login_at?->toIso8601String(),
            'created_at' => $user->created_at?->toIso8601String(),
            'deletionRequested' => $user->deletion_requested_at ? true : false,
            'deletionReason' => $user->deletion_reason,
            'lastSyncedAt' => $device ? $device->last_synced_at?->diffForHumans() : null,
            'lastSyncDevice' => $device ? ($device->device_label ?: $device->device_id) : null,
            'lastSyncDeviceId' => $device?->device_id,
            'lastSyncDeviceLabel' => $device?->device_label,
            'lastSyncAppVersion' => $device?->app_version,
            'lastSyncBuildSha' => $device?->build_sha,
            'can_delete' => $context['can_delete'],
            'owner_whatsapp' => PhoneSearch::international($user->phone, $owned->first()->currency ?? $user->displayStore?->currency),
            'stores' => $owned->take(self::STORES_SHOWN)->map(fn (Store $store) => self::storeSummary($store))->values()->all(),
            'store_count' => $owned->count(),
            'looks_after' => $context['looks_after'],
            'is_self' => $context['actor_id'] !== null && $user->id === $context['actor_id'],
        ];
    }

    /** @return array{id: string, name: string, location: ?string, status: ?array<string, mixed>} */
    public static function storeSummary(Store $store): array
    {
        return [
            'id' => $store->id,
            'name' => $store->name,
            'location' => $store->location,
            'status' => StoreStatusListFields::row($store),
        ];
    }

    /** @return Collection<int, Store> */
    public static function ownedStores(User $user): Collection
    {
        return $user->stores->sortBy([['created_at', 'asc'], ['id', 'asc']])->values();
    }
}
