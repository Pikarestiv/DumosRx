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
    ): Subscription {
        User::whereKey($owner->id)->lockForUpdate()->first();
        $endDate = self::newEndDate($owner, $billingCycle);

        $owner->subscriptions()->where('status', 'active')->update(['status' => 'expired']);

        $subscription = Subscription::create([
            'user_id' => $owner->id,
            'plan_name' => strtolower($plan),
            'start_date' => now(),
            'end_date' => $endDate,
            'status' => 'active',
            'is_trial' => false,
            'license_key' => 'DRX-'.strtoupper(Str::random(12)),
        ]);

        PaymentTransaction::create([
            'subscription_id' => $subscription->id,
            'provider' => 'bank_transfer',
            'provider_reference' => $reference ?: 'MANUAL-'.strtoupper(Str::random(10)),
            'amount' => $amount,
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
            'description' => "Activated {$plan} plan ({$billingCycle}) for {$targetLabel} via {$via}, until {$endDate->format('d/m/Y')}".($reference ? ", ref {$reference}" : ''),
        ]);

        return $subscription;
    }
}
