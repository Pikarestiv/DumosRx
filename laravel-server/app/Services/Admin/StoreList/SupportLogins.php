<?php

namespace App\Services\Admin\StoreList;

use App\Models\Role;
use App\Models\Store;
use App\Models\User;
use Illuminate\Database\Eloquent\Builder;

final class SupportLogins
{
    /** @return Builder<User> */
    public static function staffOf(Store $store): Builder
    {
        return User::where('store_id', $store->id)
            ->where('id', '!=', $store->user_id)
            ->whereNotIn('role', User::PLATFORM_ROLES)
            ->whereNotIn('role', self::customPlatformRoles());
    }

    /** @return array{count: int, includes_viewer: bool} */
    public static function access(Store $store, ?string $viewerId): array
    {
        $ids = User::where('store_id', $store->id)
            ->where(fn ($query) => $query->whereIn('role', User::PLATFORM_ROLES)->orWhereIn('role', self::customPlatformRoles()))
            ->pluck('id');

        return ['count' => $ids->count(), 'includes_viewer' => $viewerId !== null && $ids->contains($viewerId)];
    }

    /** @param  list<string>  $platformRoleSlugs */
    public static function is(User $user, array $platformRoleSlugs): bool
    {
        return $user->store_id !== null && in_array($user->role, $platformRoleSlugs, true);
    }

    /** @return Builder<Role> */
    private static function customPlatformRoles(): Builder
    {
        return Role::where('is_system', false)->select('slug');
    }
}
