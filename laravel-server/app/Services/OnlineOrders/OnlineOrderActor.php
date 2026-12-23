<?php

namespace App\Services\OnlineOrders;

use App\Exceptions\OnlineOrderRefusal;
use App\Models\PermissionGroup;
use App\Models\Store;
use App\Models\User;
use Illuminate\Http\Request;

final class OnlineOrderActor
{
    private function __construct(
        public readonly User $user,
        public readonly User $tokenUser,
        public readonly Store $store,
        public readonly ?string $deviceId,
        public readonly ?string $deviceLabel,
        public readonly ?string $appVersion,
    ) {}

    public static function resolve(Request $request, Store $store): self
    {
        $tokenUser = $request->user();
        $actingId = $request->header('X-Acting-User-Id');
        $acting = null;
        if ($actingId && $actingId !== $tokenUser->id && self::isTillAccount($tokenUser, $store)) {
            $acting = User::where('id', $actingId)
                ->where(fn ($q) => $q->where('store_id', $store->id)->orWhere('id', $store->user_id))
                ->first();
        }

        return new self(
            $acting ?? $tokenUser,
            $tokenUser,
            $store,
            self::header($request, 'X-Device-Id'),
            self::header($request, 'X-Device-Label'),
            self::header($request, 'X-App-Version'),
        );
    }

    public static function isTillAccount(User $user, Store $store): bool
    {
        return $user->id === $store->user_id || in_array($user->role, ['store_owner', 'admin', 'super_admin'], true);
    }

    public function actsForAnother(): bool
    {
        return $this->user->id !== $this->tokenUser->id;
    }

    public function isOwner(): bool
    {
        $tokenMayBeOwner = $this->tokenUser->id === $this->store->user_id || $this->tokenUser->hasRole('super_admin');

        return $tokenMayBeOwner && ($this->user->id === $this->store->user_id || $this->user->hasRole('super_admin'));
    }

    public function can(string $permission): bool
    {
        $actingMay = $this->isOwner() || self::holds($this->user, $permission);

        return $actingMay && (! $this->actsForAnother() || self::holds($this->tokenUser, $permission) || $this->tokenUser->id === $this->store->user_id);
    }

    /** Same order as StockBatchWriteGuard: a staff permission group decides, else the role. */
    public static function holds(User $user, string $permission): bool
    {
        if (in_array($user->role, ['store_owner', 'admin', 'super_admin'], true)) {
            return true;
        }
        $group = $user->permission_group_id ? PermissionGroup::find($user->permission_group_id) : null;
        if ($group) {
            return in_array($permission, $group->permissions ?? [], true);
        }

        return $user->hasPermission($permission);
    }

    public function requireDevice(): string
    {
        if (! $this->deviceId) {
            throw new OnlineOrderRefusal('device_required', 'This till did not identify itself. Update the app and try again.', 422);
        }

        return $this->deviceId;
    }

    public function authorize(string $permission): void
    {
        if (! $this->can($permission)) {
            throw new OnlineOrderRefusal('forbidden', "You need the {$permission} permission to do this.", 403);
        }
    }

    private static function header(Request $request, string $name): ?string
    {
        $value = $request->header($name);

        return filled($value) ? trim((string) $value) : null;
    }
}
