<?php

namespace App\Services\Admin\StoreList;

use App\Models\Subscription;
use App\Models\User;
use Carbon\CarbonInterface;

final class PlanSummary
{
    /**
     * @param  array{subscription: ?Subscription, state: string}  $resolved  SubscriptionService::effectiveSubscriptionWithState()
     * @return array{name: string, state: string, is_trial: bool, ends_at: ?CarbonInterface}
     */
    public static function from(array $resolved, ?User $owner): array
    {
        $subscription = $resolved['subscription']
            ?? ($resolved['state'] === 'lapsed' ? $owner?->subscriptions()->excludingNotYetStarted()->orderByDesc('end_date')->first() : null);

        return [
            'name' => $subscription->plan_name ?? 'free',
            'state' => $resolved['state'],
            'is_trial' => (bool) $subscription?->is_trial,
            'ends_at' => $subscription?->end_date,
        ];
    }
}
