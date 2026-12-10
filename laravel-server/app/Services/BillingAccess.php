<?php

namespace App\Services;

use App\Models\PermissionGroup;
use App\Models\User;

/** Owner, or a staff member whose permission group holds manage_billing.
 * See laravel-server/AGENTS.md "Billing access (manage_billing)". */
class BillingAccess
{
    public const PERMISSION = 'manage_billing';

    public const DENIED_MESSAGE = 'Only the owner, or someone the owner allows, can manage billing.';

    public static function isOwner(User $user): bool
    {
        if ($user->hasRole('super_admin') || in_array($user->role, ['store_owner', 'super_admin'], true)) {
            return true;
        }

        return $user->store()->exists();
    }

    public static function allows(User $user): bool
    {
        if (self::isOwner($user)) {
            return true;
        }

        $group = $user->permission_group_id ? PermissionGroup::find($user->permission_group_id) : null;

        return $group !== null && in_array(self::PERMISSION, $group->permissions ?? [], true);
    }
}
