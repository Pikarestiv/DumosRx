<?php

namespace App\Support;

use App\Models\Subscription;
use Carbon\CarbonInterface;

class SubscriptionReminderCadence
{
    public const DAYS_BEFORE_END = [
        'yearly' => [30, 14, 7, 3, 2, 1],
        'monthly' => [7, 3, 2, 1],
        'trial' => [7, 3, 2, 1],
        'short_trial' => [3, 2, 1],
    ];

    public const YEARLY_MIN_TERM_DAYS = 180;

    public const SHORT_TRIAL_MAX_DAYS = 14;

    public const EXPIRED_MILESTONE = 0;

    public static function cadenceFor(Subscription $subscription): string
    {
        $termDays = (int) round($subscription->start_date->diffInDays($subscription->end_date, true));

        if ($subscription->is_trial) {
            return $termDays <= self::SHORT_TRIAL_MAX_DAYS ? 'short_trial' : 'trial';
        }

        return $termDays >= self::YEARLY_MIN_TERM_DAYS ? 'yearly' : 'monthly';
    }

    public static function daysLeft(Subscription $subscription, CarbonInterface $now): int
    {
        return (int) $now->copy()->utc()->startOfDay()
            ->diffInDays($subscription->end_date->copy()->utc()->startOfDay(), false);
    }

    public static function dueMilestone(Subscription $subscription, CarbonInterface $now, int $graceDays): ?int
    {
        if ($subscription->end_date->lte($now)) {
            return $subscription->end_date->copy()->addDays($graceDays)->gt($now) ? self::EXPIRED_MILESTONE : null;
        }

        $daysLeft = self::daysLeft($subscription, $now);
        $passed = array_filter(self::DAYS_BEFORE_END[self::cadenceFor($subscription)], fn (int $days) => $days >= $daysLeft);

        return $passed === [] ? null : min($passed);
    }
}
