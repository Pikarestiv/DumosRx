<?php

namespace App\Services\Admin\Concerns;

use App\Models\User;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Validation\ValidationException;

trait GuardsDeactivation
{
    private function assertMayChangeSuperAdmin(User $target, ?User $actor, string $message): void
    {
        if ($target->hasRole('super_admin') && ! $actor?->hasRole('super_admin')) {
            throw new AuthorizationException($message);
        }
    }

    /** Call inside a transaction: the row locks are what keep two super admins from turning each other off at once. */
    private function assertAnotherActiveSuperAdmin(User $target, string $field, string $message): void
    {
        $othersActive = self::superAdminRows()
            ->orderBy('users.id')
            ->lockForUpdate()
            ->get(['users.id', 'users.is_active'])
            ->contains(fn (User $row) => $row->id !== $target->id && $row->is_active);

        if (! $othersActive) {
            throw ValidationException::withMessages([$field => $message]);
        }
    }

    /** @return Builder<User> */
    private static function superAdminRows(): Builder
    {
        return User::where(fn ($q) => $q->where('users.role', 'super_admin')
            ->orWhereHas('userRole', fn ($rq) => $rq->where('slug', 'super_admin')));
    }
}
