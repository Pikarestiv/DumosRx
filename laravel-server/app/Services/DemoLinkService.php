<?php

namespace App\Services;

use App\Models\ActivityLog;
use App\Models\Store;
use App\Models\User;
use App\Support\TokenLifetime;
use Illuminate\Support\Str;

/** Permanent demo-store sign-in links. Design notes: docs/ADMIN_IMPERSONATION.md#demo-login-links */
class DemoLinkService
{
    public function issueKey(Store $store, User $admin, bool $regenerate): string
    {
        if ($store->demo_access_key && ! $regenerate) {
            return $store->demo_access_key;
        }

        $store->demo_access_key = Str::random(48);
        $store->save();

        ActivityLog::create([
            'user_id' => $admin->id,
            'store_id' => $store->id,
            'action' => 'ADMIN_DEMO_LINK_ISSUED',
            'description' => ($regenerate ? 'Admin regenerated' : 'Admin issued')." the demo login link for {$store->name}",
        ]);

        return $store->demo_access_key;
    }

    /**
     * @param  array{id: ?string, ip: ?string, user_agent: ?string}  $device
     * @return array{token: string, user: User, store_id: string}|null
     */
    public function consume(string $key, array $device): ?array
    {
        $store = Store::where('demo_access_key', $key)->where('is_demo', true)->first();
        $user = $store?->user;

        if (! $user) {
            return null;
        }

        $tokenResult = $user->createToken('Demo Link Token', ['*'], TokenLifetime::till());
        $tokenResult->accessToken->forceFill([
            'device_id' => $device['id'] ?: 'DRX-'.strtoupper(Str::random(9)),
            'ip_address' => $device['ip'],
            'user_agent' => $device['user_agent'],
        ])->save();

        return [
            'token' => $tokenResult->plainTextToken,
            'user' => $user->append('effective_permissions'),
            'store_id' => $store->id,
        ];
    }
}
