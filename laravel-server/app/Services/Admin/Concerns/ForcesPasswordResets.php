<?php

namespace App\Services\Admin\Concerns;

use App\Models\ActivityLog;
use App\Models\User;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/** Admin "New password" (A-497, DEC-059); see laravel-server/AGENTS.md "Admin "New password": a reset link, never a password". */
trait ForcesPasswordResets
{
    /** @return array{email: string} */
    public function forcePasswordReset($id, ?string $storeId = null): array
    {
        $user = User::findOrFail($id);
        $auditStoreId = $this->passwordResetAuditStoreId($user, $storeId);

        if (blank($user->email)) {
            throw ValidationException::withMessages(['email' => 'This user has no email address, so a reset link cannot be sent.']);
        }

        DB::transaction(function () use ($user, $auditStoreId) {
            ActivityLog::create([
                'user_id' => Auth::id(),
                'store_id' => $auditStoreId,
                'action' => 'PASSWORD_RESET_FORCE',
                'description' => "Sent a password reset link to user: {$user->email} ({$user->id})",
            ]);

            $this->notifyUser($user->id, 'An administrator sent you a link to choose a new password. Check your email; the link expires in 60 minutes.', 'Security Alert');

            $this->resetLinkSender->send($user);
        });

        return ['email' => $user->email];
    }

    private function passwordResetAuditStoreId(User $user, ?string $storeId): ?string
    {
        if ($storeId === null) {
            return $user->stores()->orderBy('created_at')->value('id') ?? $user->store_id;
        }

        if ($storeId !== $user->store_id && ! $user->stores()->withTrashed()->whereKey($storeId)->exists()) {
            throw ValidationException::withMessages(['store_id' => 'This store does not belong to this user.']);
        }

        return $storeId;
    }
}
