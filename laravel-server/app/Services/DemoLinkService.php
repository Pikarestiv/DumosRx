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
        $verb = $regenerate ? 'regenerated' : 'issued';

        if ($store->demo_access_key && ! $regenerate) {
            $verb = 'copied';
        } else {
            $store->demo_access_key = Str::random(48);
            $store->save();
        }

        ActivityLog::create([
            'user_id' => $admin->id,
            'store_id' => $store->id,
            'action' => 'ADMIN_DEMO_LINK_ISSUED',
            'description' => "Admin {$verb} the demo login link for {$store->name}",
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
            'description' => ($slug === null ? 'Admin cleared' : 'Admin set')." the memorable demo link for {$store->name}",
        ]);
    }

    public function viewSlug(Store $store, User $admin): ?string
    {
        ActivityLog::create([
            'user_id' => $admin->id,
            'store_id' => $store->id,
            'action' => 'ADMIN_DEMO_SLUG_VIEWED',
            'description' => "Admin viewed the memorable demo link for {$store->name}",
        ]);

        return $store->demo_slug;
    }

    /** @return array{key: string, expires_in: int} */
    public function issueOnboardingKey(Store $store, User $admin): array
    {
        $ttlSeconds = (int) config('dumos.onboarding_link_ttl_minutes') * 60;
        $key = Str::random(48);

        Cache::put(self::ONBOARDING_CACHE_PREFIX.$key, ['store_id' => $store->id, 'admin_id' => $admin->id], $ttlSeconds);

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
        $action = 'ADMIN_DEMO_LINK_USED';
        $store = $this->demoStore($key);
        $issuedBy = $store ? $this->latestDemoIssuer($store) : null;

        if (! $store) {
            $tokenName = 'Onboarding Link Token';
            $action = 'ADMIN_ONBOARDING_LINK_USED';
            $cached = Cache::pull(self::ONBOARDING_CACHE_PREFIX.$key);
            $store = $this->storeById($cached);
            $issuedBy = is_array($cached) ? ($cached['admin_id'] ?? null) : null;
        }

        return $this->signIn($store, $tokenName, $action, $issuedBy, $device);
    }

    /**
     * @param  array{id: ?string, ip: ?string, user_agent: ?string}  $device
     * @return array{token: string, user: User, store_id: string}|null
     */
    public function consumeSlug(string $slug, array $device): ?array
    {
        $store = $this->slugStore($slug);

        return $this->signIn($store, 'Demo Link Token', 'ADMIN_DEMO_LINK_USED', $store ? $this->latestDemoIssuer($store) : null, $device);
    }

    /**
     * @param  array{id: ?string, ip: ?string, user_agent: ?string}  $device
     * @return array{token: string, user: User, store_id: string}|null
     */
    private function signIn(?Store $store, string $tokenName, string $action, ?string $issuedBy, array $device): ?array
    {
        $user = $store?->user;

        if (! $user) {
            return null;
        }

        $deviceId = $device['id'] ?: 'DRX-'.strtoupper(Str::random(9));
        $tokenResult = $user->createToken($tokenName, ['*'], TokenLifetime::till());
        $tokenResult->accessToken->forceFill([
            'device_id' => $deviceId,
            'ip_address' => $device['ip'],
            'user_agent' => $device['user_agent'],
        ])->save();

        ActivityLog::create([
            'user_id' => $user->id,
            'store_id' => $store->id,
            'action' => $action,
            'description' => $action === 'ADMIN_DEMO_LINK_USED'
                ? "The demo login link for {$store->name} was used to sign in"
                : "The one-time sign-in link for {$store->name} was used to sign in",
            'ip_address' => $device['ip'],
            'user_agent' => $device['user_agent'],
            'properties' => ['issued_by' => $issuedBy, 'device_id' => $deviceId],
        ]);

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

    private function storeById(mixed $cached): ?Store
    {
        $storeId = is_array($cached) ? ($cached['store_id'] ?? null) : $cached;

        return is_string($storeId) ? Store::find($storeId) : null;
    }

    private function latestDemoIssuer(Store $store): ?string
    {
        return ActivityLog::where('store_id', $store->id)
            ->where('action', 'ADMIN_DEMO_LINK_ISSUED')
            ->orderByDesc('id')
            ->value('user_id');
    }
}
