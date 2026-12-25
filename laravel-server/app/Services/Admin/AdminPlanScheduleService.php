<?php

namespace App\Services\Admin;

use App\Models\ActivityLog;
use App\Models\Notification;
use App\Models\PaymentTransaction;
use App\Models\Subscription;
use App\Models\User;
use App\Services\Referral\ReferralRewardService;
use App\Services\SubscriptionService;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

class AdminPlanScheduleService
{
    public const START_NOW = 'now';

    public const START_AFTER_CURRENT = 'after_current';

    public function __construct(private SubscriptionService $subscriptions) {}

    /** @return array{current: ?array, scheduled: ?array} */
    public function schedule(User $owner): array
    {
        Subscription::activateDue($owner->id);

        return [
            'current' => $this->summary($this->currentSubscription($owner)),
            'scheduled' => $this->summary($this->subscriptions->scheduledSubscription($owner)),
        ];
    }

    public function assertNothingScheduled(User $owner): void
    {
        Subscription::activateDue($owner->id);
        $scheduled = $this->subscriptions->scheduledSubscription($owner);

        if ($scheduled) {
            throw ValidationException::withMessages([
                'start' => ucfirst($scheduled->plan_name)." plan already scheduled to start on {$scheduled->start_date->format('d/m/Y')}. Only one plan can be queued at a time.",
            ]);
        }
    }

    public function activatePaidPlan(User $owner, string $plan, string $billingCycle, $amount, ?string $reference, bool $awardReferralReward, string $start, array $metadata, string $noun): Subscription
    {
        $this->assertNothingScheduled($owner);

        $startDate = now();
        if ($start === self::START_AFTER_CURRENT) {
            $current = $this->currentSubscription($owner) ?? throw ValidationException::withMessages([
                'start' => 'There is no current plan to start after. Activate this plan now instead.',
            ]);
            $startDate = $current->end_date->copy();
        }

        $endDate = $billingCycle === 'yearly' ? $startDate->copy()->addYear() : $startDate->copy()->addMonth();

        $wouldShortenExisting = $owner->subscriptions()
            ->where('status', 'active')
            ->where('end_date', '>', $endDate)
            ->exists();

        if ($wouldShortenExisting) {
            throw new \Exception("{$noun} already has an active subscription that extends beyond this billing cycle. Activating this plan would shorten their remaining paid time; extend or cancel it first.");
        }

        if ($start === self::START_NOW) {
            $owner->subscriptions()->where('status', 'active')->update(['status' => 'expired']);
        }

        $subscription = Subscription::create([
            'user_id' => $owner->id,
            'plan_name' => strtolower($plan),
            'start_date' => $startDate,
            'end_date' => $endDate,
            'status' => $start === self::START_NOW ? 'active' : Subscription::SCHEDULED,
            'is_trial' => false,
            'license_key' => 'DRX-'.strtoupper(Str::random(12)),
        ]);

        PaymentTransaction::create([
            'subscription_id' => $subscription->id,
            'provider' => 'bank_transfer',
            'provider_reference' => $reference ?: 'MANUAL-'.strtoupper(Str::random(10)),
            'amount' => $amount,
            'currency' => 'NGN',
            'status' => 'success',
            'metadata' => array_merge([
                'plan_name' => ucfirst($plan),
                'billing_cycle' => $billingCycle,
                'recorded_by' => Auth::id(),
            ], $metadata),
        ]);

        if ($awardReferralReward) {
            app(ReferralRewardService::class)->award($owner, $subscription, (float) $amount, ucfirst($plan));
        }

        return $subscription;
    }

    public function activationMessage(Subscription $subscription): string
    {
        $plan = ucfirst($subscription->plan_name);

        if ($subscription->status === Subscription::SCHEDULED) {
            return "Your {$plan} plan has been scheduled. It starts on {$subscription->start_date->format('d/m/Y')}, when your current plan ends, and runs until {$subscription->end_date->format('d/m/Y')}.";
        }

        return "Your {$plan} plan has been activated, valid until {$subscription->end_date->format('d/m/Y')}.";
    }

    public function activationLogSuffix(Subscription $subscription): string
    {
        return $subscription->status === Subscription::SCHEDULED
            ? ", scheduled to start {$subscription->start_date->toDateString()}"
            : '';
    }

    public function endTrial(User $owner, string $subjectLabel): void
    {
        DB::transaction(function () use ($owner, $subjectLabel) {
            Subscription::activateDue($owner->id);

            $trial = $owner->subscriptions()
                ->where('status', 'active')
                ->where('is_trial', true)
                ->where('end_date', '>', now())
                ->latest()
                ->first() ?? throw ValidationException::withMessages(['trial' => 'This account has no active free trial to end.']);

            $endedAt = now();
            $trial->update(['status' => 'expired', 'end_date' => $endedAt]);

            $promoted = $this->promoteScheduledAfter($owner, $endedAt);
            $plan = ucfirst($trial->plan_name);

            ActivityLog::create([
                'user_id' => Auth::id(),
                'action' => 'END_FREE_TRIAL',
                'description' => "Ended {$plan} Free Trial for {$subjectLabel}".($promoted ? ", started the scheduled {$promoted->plan_name} plan" : ''),
            ]);

            Notification::create([
                'user_id' => $owner->id,
                'title' => 'Free Trial Ended',
                'message' => $promoted
                    ? "Your {$plan} Free Trial has been ended. Your ".ucfirst($promoted->plan_name)." plan has started today and runs until {$promoted->end_date->format('d/m/Y')}."
                    : "Your {$plan} Free Trial has been ended. Your account is now on the Free plan; upgrade any time to get the paid features back.",
                'type' => 'warning',
                'is_read' => false,
            ]);
        });
    }

    private function promoteScheduledAfter(User $owner, Carbon $at): ?Subscription
    {
        $stillCovered = $owner->subscriptions()->where('status', 'active')->where('end_date', '>', $at)->exists();
        $scheduled = $this->subscriptions->scheduledSubscription($owner);

        if ($stillCovered || ! $scheduled) {
            return null;
        }

        $term = (int) $scheduled->start_date->diffInSeconds($scheduled->end_date, true);
        $scheduled->update([
            'status' => 'active',
            'start_date' => $at,
            'end_date' => $at->copy()->addSeconds($term),
        ]);

        return $scheduled;
    }

    private function currentSubscription(User $owner): ?Subscription
    {
        return $owner->subscriptions()
            ->where('status', 'active')
            ->where('end_date', '>', now())
            ->orderByDesc('end_date')
            ->first();
    }

    private function summary(?Subscription $subscription): ?array
    {
        return $subscription ? [
            'plan' => $subscription->plan_name,
            'is_trial' => (bool) $subscription->is_trial,
            'start_date' => $subscription->start_date->toIso8601String(),
            'end_date' => $subscription->end_date->toIso8601String(),
        ] : null;
    }
}
