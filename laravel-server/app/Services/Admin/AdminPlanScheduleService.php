<?php

namespace App\Services\Admin;

use App\Models\ActivityLog;
use App\Models\Notification;
use App\Models\PaymentTransaction;
use App\Models\Subscription;
use App\Models\User;
use App\Services\Referral\ReferralRewardService;
use App\Services\SubscriptionService;
use Carbon\CarbonInterface;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

class AdminPlanScheduleService
{
    public const START_NOW = 'now';

    public const START_AFTER_CURRENT = 'after_current';

    public const REBATE_RULES = [
        'rebate_amount' => 'sometimes|nullable|numeric|decimal:0,2|min:0|max:9999999999.99',
        'rebate_reason' => 'sometimes|nullable|string|max:120',
    ];

    public const NO_REBATE = ['rebate_amount' => null, 'rebate_reason' => null];

    public function __construct(private SubscriptionService $subscriptions) {}

    /** @return array{current: ?array, scheduled: ?array, trial: ?array, covered_after_trial_until: ?string} */
    public function schedule(User $owner): array
    {
        Subscription::activateDue($owner->id);
        $trial = $owner->subscriptions()->activeTrial()->latest()->first();
        $cover = $trial ? $this->currentSubscription($owner, $trial) : null;

        return [
            'current' => $this->summary($this->currentSubscription($owner)),
            'scheduled' => $this->summary($this->subscriptions->scheduledSubscription($owner)),
            'trial' => $this->summary($trial),
            'covered_after_trial_until' => $cover?->end_date->toIso8601String(),
        ];
    }

    public function assertNothingScheduled(User $owner): void
    {
        $this->lockOwner($owner);
        Subscription::activateDue($owner->id);
        $scheduled = $this->subscriptions->scheduledSubscription($owner);

        if ($scheduled) {
            throw ValidationException::withMessages([
                'start' => ucfirst($scheduled->plan_name)." plan already scheduled to start on {$scheduled->start_date->format('d/m/Y')}. Only one plan can be queued at a time.",
            ]);
        }
    }

    /** @return array{rebate_amount: ?float, rebate_reason: ?string} */
    public function normalizeRebate(array $validated): array
    {
        $amount = (float) ($validated['rebate_amount'] ?? 0);
        $reason = (string) preg_replace('/^[\s\p{Z}\x{FEFF}]+|[\s\p{Z}\x{FEFF}]+$/u', '', (string) ($validated['rebate_reason'] ?? ''));

        if ($amount > 0 && $reason === '') {
            throw ValidationException::withMessages(['rebate_reason' => 'Give a reason for the rebate.']);
        }

        if ($amount <= 0 && $reason !== '') {
            throw ValidationException::withMessages(['rebate_reason' => 'A rebate reason needs a rebate amount above zero.']);
        }

        return $amount > 0 ? ['rebate_amount' => $amount, 'rebate_reason' => $reason] : self::NO_REBATE;
    }

    /** @param array{rebate_amount: ?float, rebate_reason: ?string} $rebate */
    public function activatePaidPlan(User $owner, string $plan, string $billingCycle, $amount, ?string $reference, bool $awardReferralReward, string $start, array $metadata, string $noun, array $rebate = self::NO_REBATE): Subscription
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
            'rebate_amount' => $rebate['rebate_amount'],
            'rebate_reason' => $rebate['rebate_reason'],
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

    /** @param array{rebate_amount: ?float, rebate_reason: ?string} $rebate */
    public function activationLogSuffix(Subscription $subscription, array $rebate = self::NO_REBATE): string
    {
        $rebateNote = $rebate['rebate_amount'] === null
            ? ''
            : ', rebate '.PaymentTransaction::formatRebate($rebate['rebate_amount'])." ({$rebate['rebate_reason']})";

        return $rebateNote.($subscription->status === Subscription::SCHEDULED
            ? ", scheduled to start {$subscription->start_date->toDateString()}"
            : '');
    }

    public function endTrial(User $owner, string $subjectLabel): void
    {
        DB::transaction(function () use ($owner, $subjectLabel) {
            $this->lockOwner($owner);
            Subscription::activateDue($owner->id);

            $trial = $owner->subscriptions()
                ->activeTrial()
                ->latest()
                ->first() ?? throw ValidationException::withMessages(['trial' => 'This account has no active free trial to end.']);

            $endedAt = now();
            $trial->update(['status' => 'expired', 'end_date' => $endedAt]);

            $cover = $this->currentSubscription($owner);
            $queued = $this->pullScheduledForward($owner, $cover ? $cover->end_date->copy() : $endedAt);
            $started = $queued?->status === 'active';
            $plan = ucfirst($trial->plan_name);

            ActivityLog::create([
                'user_id' => Auth::id(),
                'action' => 'END_FREE_TRIAL',
                'description' => "Ended {$plan} Free Trial for {$subjectLabel}".match (true) {
                    $started => ", started the scheduled {$queued->plan_name} plan",
                    $queued !== null => ", moved the scheduled {$queued->plan_name} plan to start {$queued->start_date->toDateString()}",
                    default => '',
                },
            ]);

            Notification::create([
                'user_id' => $owner->id,
                'title' => 'Free Trial Ended',
                'message' => $this->endTrialMessage($plan, $cover, $queued),
                'type' => 'warning',
                'is_read' => false,
            ]);
        });
    }

    private function endTrialMessage(string $plan, ?Subscription $cover, ?Subscription $queued): string
    {
        $ended = "Your {$plan} Free Trial has been ended.";

        if ($queued?->status === 'active') {
            return "{$ended} Your ".ucfirst($queued->plan_name)." plan has started today and runs until {$queued->end_date->format('d/m/Y')}.";
        }

        if ($cover) {
            return "{$ended} Your ".ucfirst($cover->plan_name)." plan continues until {$cover->end_date->format('d/m/Y')}."
                .($queued ? ' Your '.ucfirst($queued->plan_name)." plan now starts on {$queued->start_date->format('d/m/Y')}." : '');
        }

        return "{$ended} Your account is now on the Free plan; upgrade any time to get the paid features back.";
    }

    private function pullScheduledForward(User $owner, CarbonInterface $startsAt): ?Subscription
    {
        $scheduled = $this->subscriptions->scheduledSubscription($owner);

        if (! $scheduled || $startsAt->gte($scheduled->start_date)) {
            return null;
        }

        $term = (int) $scheduled->start_date->diffInSeconds($scheduled->end_date, true);
        $scheduled->update([
            'status' => $startsAt->isFuture() ? Subscription::SCHEDULED : 'active',
            'start_date' => $startsAt,
            'end_date' => $startsAt->copy()->addSeconds($term),
        ]);

        return $scheduled;
    }

    private function lockOwner(User $owner): void
    {
        User::withTrashed()->whereKey($owner->id)->lockForUpdate()->first(['id']);
    }

    private function currentSubscription(User $owner, ?Subscription $except = null): ?Subscription
    {
        return $owner->subscriptions()
            ->where('status', 'active')
            ->where('end_date', '>', now())
            ->when($except, fn ($q) => $q->whereKeyNot($except->id))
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
