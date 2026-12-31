<?php

namespace App\Services\Admin\Users;

use App\Models\ActivityLog;
use App\Models\User;
use App\Services\Auth\PasswordResetLinkSender;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Log;
use Throwable;

class PlatformInviteSender
{
    public function __construct(private PasswordResetLinkSender $links) {}

    public function send(User $user): bool
    {
        try {
            $this->links->send($user, next: 'admin');
        } catch (Throwable $e) {
            Log::error("Platform invite email failed for user {$user->id}: ".$e->getMessage());

            return false;
        }

        ActivityLog::create([
            'user_id' => Auth::id(),
            'action' => 'PLATFORM_INVITE_SENT',
            'description' => "Sent a set-password link to new {$user->role} account {$user->email} ({$user->id})",
            'properties' => ['target_user_id' => $user->id],
        ]);

        return true;
    }
}
