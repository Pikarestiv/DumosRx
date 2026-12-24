<?php

namespace App\Services\Wrapped;

use App\Models\Store;
use App\Models\User;
use App\Services\Admin\BroadcastEmailService;
use Closure;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Cache;

class WrappedRecipients
{
    private const CHUNK = 100;

    /**
     * @param  array<int, string>  $storeIds
     * @param  array<int, string>  $userIds
     * @param  Closure(User, Collection<int, Store>): void  $each
     */
    public function each(array $storeIds, array $userIds, Closure $each): void
    {
        User::query()
            ->whereHas('stores')
            ->when($storeIds || $userIds, fn (Builder $q) => $q->where(fn (Builder $scope) => $scope
                ->when($userIds, fn (Builder $u) => $u->whereIn('id', $userIds))
                ->when($storeIds, fn (Builder $s) => $s->orWhereHas('stores', fn (Builder $st) => $st->whereIn('id', $storeIds)))))
            ->with('stores')
            ->chunkById(self::CHUNK, function (Collection $owners) use ($storeIds, $userIds, $each) {
                foreach ($owners as $owner) {
                    $stores = ($storeIds === [] || in_array($owner->id, $userIds, true))
                        ? $owner->stores
                        : $owner->stores->whereIn('id', $storeIds)->values();
                    $each($owner, $stores);
                }
            });
    }

    public function ownerSkipReason(User $owner): ?string
    {
        return match (true) {
            blank($owner->email) => 'no email address',
            str_ends_with(strtolower($owner->email), BroadcastEmailService::PLACEHOLDER_EMAIL_DOMAIN) => 'placeholder email address',
            ! $owner->is_active => 'inactive account',
            $this->alreadySent($owner) => 'already sent',
            default => null,
        };
    }

    public function markSent(User $owner): void
    {
        Cache::put($this->key($owner), now()->toIso8601String(), now()->addDays(90));
    }

    private function alreadySent(User $owner): bool
    {
        return Cache::has($this->key($owner));
    }

    private function key(User $owner): string
    {
        return 'wrapped:'.WrappedStatsService::YEAR.':sent:'.$owner->id;
    }
}
