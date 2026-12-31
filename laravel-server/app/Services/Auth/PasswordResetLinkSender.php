<?php

namespace App\Services\Auth;

use App\Mail\PasswordResetEmail;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;

class PasswordResetLinkSender
{
    public function send(User $user, ?string $next = null): void
    {
        $token = Str::random(64);

        DB::table('password_reset_tokens')->updateOrInsert(
            ['email' => $user->email],
            ['token' => Hash::make($token), 'created_at' => now()]
        );

        $resetUrl = config('app.frontend_url')."/reset-password?token=$token&email=".urlencode($user->email).($next === null ? '' : '&next='.urlencode($next));

        Mail::to($user->email)->send(new PasswordResetEmail($user, $resetUrl));
    }
}
