<?php

namespace App\Services\Admin;

use App\Models\ActivityLog;
use App\Models\PaymentTransaction;
use App\Models\Subscription;
use App\Models\User;
use App\Services\Referral\ReferralRewardService;
use Carbon\CarbonInterface;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

class ManualPlanActivation
{
    public const PAYMENT_METHODS = [
        'transfer' => 'transfer',
        'cash' => 'cash',
        'card_pos' => 'card (POS)',
        'mobile_money' => 'mobile money',
        'other' => 'other',
    ];

    public static function paidTo(User $owner): ?CarbonInterface
    {
        $paidEnd = $owner->subscriptions()
            ->where('status', 'active')
            ->where('is_trial', false)
            ->where('end_date', '>', now())
            ->max('end_date');

        return $paidEnd ? Carbon::parse($paidEnd) : null;
    }

    public static function newEndDate(User $owner, string $billingCycle): CarbonInterface
    {
        $from = self::paidTo($owner) ?? now();

        return $billingCycle === 'yearly' ? $from->addYearNoOverflow() : $from->addMonthNoOverflow();
    }

    /**
     * @param  array<string, string>  $target
     * @param  array{rebate_amount: ?float, rebate_reason: ?string}  $rebate
     */
    public function activate(
        User $owner,
        string $plan,
        string $billingCycle,
        float|int|string $amount,
        string $currency,
        ?string $reference,
        ?string $paymentMethod,
        bool $awardReferralReward,
        array $target,
        string $targetLabel,
        string $start = AdminPlanScheduleService::START_NOW,
        array $rebate = AdminPlanScheduleService::NO_REBATE,
    ): Subscription {
        $schedule = app(AdminPlanScheduleService::class);
        $schedule->assertNothingScheduled($owner);

        if ($start === AdminPlanScheduleService::START_AFTER_CURRENT) {
            $startDate = ($schedule->currentSubscription($owner) ?? throw ValidationException::withMessages([
                'start' => 'There is no current plan to start after. Activate this plan now instead.',
            ]))->end_date->copy();
            $endDate = $billingCycle === 'yearly' ? $startDate->copy()->addYearNoOverflow() : $startDate->copy()->addMonthNoOverflow();
        } else {
            $startDate = now();
            $endDate = self::newEndDate($owner, $billingCycle);
            $owner->subscriptions()->where('status', 'active')->update(['status' => 'expired']);
        }

        $subscription = Subscription::create([
            'user_id' => $owner->id,
            'plan_name' => strtolower($plan),
            'start_date' => $startDate,
            'end_date' => $endDate,
            'status' => $start === AdminPlanScheduleService::START_AFTER_CURRENT ? Subscription::SCHEDULED : 'active',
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
            'currency' => $currency,
            'status' => 'success',
            'metadata' => [
                'plan_name' => ucfirst($plan),
                'billing_cycle' => $billingCycle,
                'recorded_by' => Auth::id(),
                ...$target,
                ...($paymentMethod ? ['payment_method' => $paymentMethod] : []),
            ],
        ]);

        if ($awardReferralReward) {
            app(ReferralRewardService::class)->award($owner, $subscription, (float) $amount, ucfirst($plan));
        }

        $via = $paymentMethod ? self::PAYMENT_METHODS[$paymentMethod] : 'bank transfer';
        ActivityLog::create([
            'user_id' => Auth::id(),
            'action' => 'ACTIVATE_PAID_PLAN',
            'description' => "Activated {$plan} plan ({$billingCycle}) for {$targetLabel} via {$via}, until {$endDate->format('d/m/Y')}"
                .($reference ? ", ref {$reference}" : '').$schedule->activationLogSuffix($subscription, $rebate),
        ]);

        return $subscription;
    }
}
