<?php

namespace App\Services\Admin\Concerns;

use App\Models\User;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Validation\ValidationException;

trait GuardsDeactivation
{
    private function assertDeactivationAllowed(User $target, ?User $actor): void
    {
        if (! $target->hasRole('super_admin')) {
            return;
        }

        $othersActive = User::where('id', '!=', $target->id)
            ->where('is_active', true)
            ->where(fn ($q) => $q->where('role', 'super_admin')->orWhereHas('userRole', fn ($rq) => $rq->where('slug', 'super_admin')))
            ->exists();

        if (! $othersActive) {
            throw ValidationException::withMessages(['user' => 'There must always be at least one super admin.']);
        }

        if (! $actor?->hasRole('super_admin')) {
            throw new AuthorizationException('Only a super admin can turn off another super admin.');
        }
    }
}
