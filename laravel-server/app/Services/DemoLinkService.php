<?php

namespace App\Services;

use App\Models\ActivityLog;
use App\Models\Store;
use App\Models\User;
use App\Support\TokenLifetime;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Str;

/** Permanent demo-store and one-time onboarding sign-in links. Design notes: docs/ADMIN_IMPERSONATION.md#demo-login-links and #one-time-onboarding-links */
class DemoLinkService
{
    private const ONBOARDING_CACHE_PREFIX = 'onboarding_link:';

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

    public function setSlug(Store $store, User $admin, ?string $slug): void
    {
        if ($store->demo_slug === $slug) {
            return;
        }

        $store->demo_slug = $slug;
        $store->save();

        ActivityLog::create([
            'user_id' => $admin->id,
            'store_id' => $store->id,
            'action' => 'ADMIN_DEMO_SLUG_CHANGED',
            'description' => $slug === null
                ? "Admin cleared the memorable demo link for {$store->name}"
                : "Admin set the memorable demo link for {$store->name} to /start/{$slug}",
        ]);
    }

    /** @return array{key: string, expires_in: int} */
    public function issueOnboardingKey(Store $store, User $admin): array
    {
        $ttlSeconds = (int) config('dumos.onboarding_link_ttl_minutes') * 60;
        $key = Str::random(48);

        Cache::put(self::ONBOARDING_CACHE_PREFIX.$key, $store->id, $ttlSeconds);

        ActivityLog::create([
            'user_id' => $admin->id,
            'store_id' => $store->id,
            'action' => 'ADMIN_ONBOARDING_LINK_ISSUED',
            'description' => "Admin issued a one-time sign-in link for {$store->name}",
        ]);

        return ['key' => $key, 'expires_in' => $ttlSeconds];
    }

    /**
     * @param  array{id: ?string, ip: ?string, user_agent: ?string}  $device
     * @return array{token: string, user: User, store_id: string}|null
     */
    public function consume(string $key, array $device): ?array
    {
        $tokenName = 'Demo Link Token';
        $store = $this->demoStore($key);

        if (! $store) {
            $tokenName = 'Onboarding Link Token';
            $store = $this->storeById(Cache::pull(self::ONBOARDING_CACHE_PREFIX.$key));
        }

        return $this->signIn($store, $tokenName, $device);
    }

    /**
     * @param  array{id: ?string, ip: ?string, user_agent: ?string}  $device
     * @return array{token: string, user: User, store_id: string}|null
     */
    public function consumeSlug(string $slug, array $device): ?array
    {
        return $this->signIn($this->slugStore($slug), 'Demo Link Token', $device);
    }

    /**
     * @param  array{id: ?string, ip: ?string, user_agent: ?string}  $device
     * @return array{token: string, user: User, store_id: string}|null
     */
    private function signIn(?Store $store, string $tokenName, array $device): ?array
    {
        $user = $store?->user;

        if (! $user) {
            return null;
        }

        $tokenResult = $user->createToken($tokenName, ['*'], TokenLifetime::till());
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

    /** @return array{store_id: string, store_name: string}|null */
    public function peek(string $key): ?array
    {
        return $this->describe($this->demoStore($key) ?? $this->storeById(Cache::get(self::ONBOARDING_CACHE_PREFIX.$key)));
    }

    /** @return array{store_id: string, store_name: string}|null */
    public function peekSlug(string $slug): ?array
    {
        return $this->describe($this->slugStore($slug));
    }

    /** @return array{store_id: string, store_name: string}|null */
    private function describe(?Store $store): ?array
    {
        if (! $store?->user) {
            return null;
        }

        return ['store_id' => $store->id, 'store_name' => $store->name];
    }

    private function demoStore(string $key): ?Store
    {
        return Store::where('demo_access_key', $key)->where('is_demo', true)->first();
    }

    private function slugStore(string $slug): ?Store
    {
        if (app()->isProduction()) {
            return null;
        }

        return Store::where('demo_slug', $slug)->where('is_demo', true)->first();
    }

    private function storeById(mixed $storeId): ?Store
    {
        return is_string($storeId) ? Store::find($storeId) : null;
    }
}
