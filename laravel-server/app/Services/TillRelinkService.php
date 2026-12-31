<?php

namespace App\Services;

use App\Http\Middleware\CheckAccountStatus;
use App\Http\Middleware\EnsureEmailIsVerified;
use App\Models\ActivityLog;
use App\Models\Store;
use App\Models\User;
use App\Support\TokenLifetime;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Support\Facades\Cache;

class TillRelinkService
{
    public const TTL_SECONDS = 900;

    private const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

    private const LENGTH = 8;

    public function __construct(
        private CheckAccountStatus $accountStatus,
        private SubscriptionService $subscriptions,
    ) {}

    public function generate(User $owner, Store $store, array $device): array
    {
        $code = $this->randomCode();
        $expiresAt = now()->addSeconds(self::TTL_SECONDS);

        Cache::put($this->cacheKey($code), [
            'user_id' => $store->user_id,
            'store_id' => $store->id,
            'created_by' => $owner->id,
        ], $expiresAt);

        $this->auditIssued($owner, $store, $expiresAt, $device);

        return ['code' => $code, 'expires_at' => $expiresAt->toIso8601String()];
    }

    public function generateForAdmin(User $admin, Store $store, array $device): array
    {
        $owner = $store->user;
        if (! $owner) {
            throw new HttpResponseException(response()->json(['message' => 'Store owner not found.'], 404));
        }

        $this->refuseBlockedAccounts($owner, $store);

        $code = $this->randomCode();
        $expiresAt = now()->addSeconds(self::TTL_SECONDS);

        Cache::put($this->cacheKey($code), [
            'user_id' => $store->user_id,
            'store_id' => $store->id,
            'created_by' => $admin->id,
            'issued_by_admin' => true,
        ], $expiresAt);

        $this->auditIssuedByAdmin($admin, $store, $expiresAt, $device);

        return ['code' => $code, 'expires_at' => $expiresAt->toIso8601String()];
    }

    /** @return array|null the login() response body, or null for an unknown, expired, used or other-store code */
    public function consume(string $code, string $storeId, array $device): ?array
    {
        $entry = Cache::pull($this->cacheKey($this->normalize($code)));

        if (! is_array($entry) || ! hash_equals((string) $entry['store_id'], $storeId) || ! $this->claim($code)) {
            return null;
        }

        $owner = User::find($entry['user_id']);
        $store = Store::withTrashed()->find($entry['store_id']);

        if (! $owner || ! $store || $store->user_id !== $owner->id) {
            return null;
        }

        $this->refuseBlockedAccounts($owner, $store);
        $this->subscriptions->enforceStaffLimits($owner);

        $tokenResult = $owner->createToken('Client App', ['*'], TokenLifetime::till());
        $tokenResult->accessToken->forceFill([
            'device_id' => $device['id'] ?: ('DRX-'.strtoupper(\Illuminate\Support\Str::random(9))),
            'ip_address' => $device['ip'],
            'user_agent' => $device['user_agent'],
        ])->save();

        $issuedByAdmin = (bool) ($entry['issued_by_admin'] ?? false);
        $this->audit($owner, $store, $entry['created_by'], $device, $issuedByAdmin);

        return [
            'message' => 'Login successful',
            'user' => $owner->append('effective_permissions'),
            'token' => $tokenResult->plainTextToken,
            'store_id' => $store->id,
            'role' => $owner->role,
            'require_email_verification' => EnsureEmailIsVerified::isRequired(),
        ];
    }

    private function refuseBlockedAccounts(User $owner, Store $store): void
    {
        $refusal = $this->accountStatus->refusalFor($owner, $store) ?? EnsureEmailIsVerified::refusalFor($owner);

        if ($refusal) {
            throw new HttpResponseException($refusal);
        }
    }

    private function claim(string $code): bool
    {
        return Cache::add('till_relink_used:'.hash('sha256', $this->normalize($code)), 1, self::TTL_SECONDS);
    }

    private function auditIssued(User $owner, Store $store, \DateTimeInterface $expiresAt, array $device): void
    {
        ActivityLog::create([
            'user_id' => $owner->id,
            'store_id' => $store->id,
            'action' => 'TILL_RELINK_CODE_ISSUED',
            'description' => 'Till re-link code issued',
            'ip_address' => $device['ip'],
            'user_agent' => $device['user_agent'],
            'properties' => ['expires_at' => $expiresAt->format(DATE_ATOM)],
        ]);
    }

    private function auditIssuedByAdmin(User $admin, Store $store, \DateTimeInterface $expiresAt, array $device): void
    {
        ActivityLog::create([
            'user_id' => $admin->id,
            'store_id' => $store->id,
            'action' => 'TILL_RELINK_CODE_ISSUED_BY_ADMIN',
            'description' => "Till re-link code issued by an admin for {$store->name}",
            'ip_address' => $device['ip'] ?? null,
            'user_agent' => $device['user_agent'] ?? null,
            'properties' => [
                'expires_at' => $expiresAt->format(DATE_ATOM),
                'admin_id' => $admin->id,
                'admin_email' => $admin->email,
            ],
        ]);
    }

    private function audit(User $owner, Store $store, ?string $createdBy, array $device, bool $issuedByAdmin = false): void
    {
        $label = $device['label'] ?: 'Unnamed device';
        $desc = $issuedByAdmin
            ? "Till re-linked with an admin-issued code on {$label}"
            : "Till re-linked with an owner code on {$label}";

        ActivityLog::create([
            'user_id' => $owner->id,
            'store_id' => $store->id,
            'action' => 'TILL_RELINKED',
            'description' => $desc,
            'ip_address' => $device['ip'],
            'user_agent' => $device['user_agent'],
            'properties' => [
                'created_by' => $createdBy,
                'issued_by_admin' => $issuedByAdmin,
                'device_id' => $device['id'],
                'device_label' => $device['label'],
            ],
        ]);
    }

    private function randomCode(): string
    {
        $last = strlen(self::ALPHABET) - 1;

        return implode('', array_map(
            fn () => self::ALPHABET[random_int(0, $last)],
            range(1, self::LENGTH),
        ));
    }

    private function normalize(string $code): string
    {
        return strtoupper(trim($code));
    }

    private function cacheKey(string $code): string
    {
        return 'till_relink:'.hash('sha256', $code);
    }
}
