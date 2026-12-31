<?php

namespace App\Services\Admin;

use App\Models\Store;
use App\Models\StoreStatusSnapshot;
use App\Models\User;
use App\Services\Admin\StoreList\StoreListManager;
use App\Services\Admin\StoreStatus\StoreStatusListFields;
use App\Services\Admin\Users\UserListRow;
use App\Services\Auth\TillTokenRotator;
use Illuminate\Support\Facades\DB;

class AdminUserDetailService
{
    public const MAX_STORES = 50;

    public function __construct(
        private AdminUserService $users,
        private AdminUserDeviceService $devices,
    ) {}

    /** @return array<string, mixed> */
    public function show(string $id, ?User $viewer): array
    {
        $user = User::with(UserListRow::eagerLoads())
            ->withExists(['subscriptions as on_trial' => fn ($q) => $q->activeTrial()])
            ->findOrFail($id);

        $platformRoleSlugs = AdminUserService::platformRoleSlugs();
        $isTeam = in_array($user->role, $platformRoleSlugs, true);
        $owned = UserListRow::ownedStores($user)->take(self::MAX_STORES);
        $staffCounts = $this->staffCounts($owned->pluck('id')->all(), $platformRoleSlugs);

        $detail = UserListRow::toArray($user, [
            'device' => $this->devices->latestDevicePerUser([$user->id])->get($user->id),
            'actor_id' => $viewer?->id,
            'platform_role_slugs' => $platformRoleSlugs,
            'can_delete' => $this->users->canDeleteUser($user, $viewer?->id, $platformRoleSlugs),
            'looks_after' => $isTeam ? (StoreListManager::storeCounts([$user->id])[$user->id] ?? 0) : 0,
        ]);

        $detail['stores'] = $owned->map(fn (Store $store) => UserListRow::storeSummary($store) + $this->plan($store) + [
            'staff_count' => $staffCounts[$store->id] ?? 0,
        ])->values()->all();
        $detail['sign_in'] = ['last_login_at' => $user->last_login_at?->toIso8601String(), 'devices' => $this->signedInDevices($user)];

        if ($isTeam) {
            $detail['looks_after_stores'] = $this->looksAfterStores($user);
        }

        if ($viewer?->hasRole('super_admin')) {
            $detail['permissions'] = $user->effective_permissions;
        }

        return $detail;
    }

    /** @return array{plan_name: ?string, plan_ends_at: ?string, plan_is_trial: ?bool} */
    private function plan(Store $store): array
    {
        $snapshot = $store->relationLoaded('statusSnapshot') ? $store->statusSnapshot : null;
        $known = $snapshot instanceof StoreStatusSnapshot && StoreStatusListFields::hasListColumns();

        return [
            'plan_name' => $known ? $snapshot->plan_name : null,
            'plan_ends_at' => $known ? $snapshot->plan_ends_at?->toIso8601String() : null,
            'plan_is_trial' => $known ? $snapshot->plan_is_trial : null,
        ];
    }

    /**
     * @param  list<string>  $storeIds
     * @param  list<string>  $platformRoleSlugs
     * @return array<string, int>
     */
    private function staffCounts(array $storeIds, array $platformRoleSlugs): array
    {
        if ($storeIds === []) {
            return [];
        }

        return User::whereIn('users.store_id', $storeIds)
            ->where('users.is_active', true)
            ->whereNotIn('users.role', $platformRoleSlugs)
            ->whereNotExists(fn ($q) => $q->selectRaw('1')->from('stores')->whereColumn('stores.id', 'users.store_id')->whereColumn('stores.user_id', 'users.id'))
            ->groupBy('users.store_id')
            ->selectRaw('users.store_id, COUNT(*) AS staff')
            ->pluck('staff', 'users.store_id')
            ->map(fn ($count) => (int) $count)
            ->all();
    }

    private function signedInDevices(User $user): int
    {
        return DB::table('personal_access_tokens')
            ->where('tokenable_type', User::class)
            ->where('tokenable_id', $user->id)
            ->whereNotIn('name', ['Impersonation Token', 'admin-refresh', TillTokenRotator::ROTATED_NAME])
            ->where(fn ($q) => $q->whereNull('expires_at')->orWhere('expires_at', '>', now()))
            ->count();
    }

    /** @return list<array<string, mixed>> */
    private function looksAfterStores(User $member): array
    {
        $query = Store::query()->where('stores.is_demo', false);
        StoreListManager::filter($query, $member->id);
        StoreStatusListFields::withSnapshots($query);

        return $query->orderBy('stores.name')->orderBy('stores.id')->limit(self::MAX_STORES)->get()
            ->map(fn (Store $store) => UserListRow::storeSummary($store))->all();
    }
}
