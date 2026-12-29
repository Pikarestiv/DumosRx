<?php

namespace App\Services\Admin\StoreList;

use App\Models\PaymentTransaction;
use App\Models\Subscription;
use App\Models\User;
use App\Support\CurrencyTotals;
use Illuminate\Database\Eloquent\Builder;

final class StoreBillingSummary
{
    private const BILLING_CYCLES = ['monthly', 'yearly'];

    /** @return array{paid_by_currency: object, payments_count: int} */
    public static function forOwner(?User $owner): array
    {
        $payments = $owner ? self::successfulPayments($owner)->get(['amount', 'currency']) : collect();

        return [
            'paid_by_currency' => (object) CurrencyTotals::fromPairs($payments->map(fn (PaymentTransaction $payment) => [
                'currency' => $payment->currency,
                'amount' => $payment->amount,
            ])),
            'payments_count' => $payments->count(),
        ];
    }

    public static function billingCycle(?User $owner): ?string
    {
        $metadata = $owner ? self::successfulPayments($owner)->orderByDesc('created_at')->orderByDesc('id')->value('metadata') : null;
        $cycle = is_array($metadata) ? ($metadata['billing_cycle'] ?? $metadata['interval'] ?? null) : null;

        return in_array($cycle, self::BILLING_CYCLES, true) ? $cycle : null;
    }

    /** @return Builder<PaymentTransaction> */
    private static function successfulPayments(User $owner): Builder
    {
        return PaymentTransaction::where('status', 'success')
            ->where(fn ($query) => $query
                ->whereIn('subscription_id', Subscription::where('user_id', $owner->id)->select('id'))
                ->orWhere('metadata->user_id', $owner->id));
    }
}
