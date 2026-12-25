<?php

namespace App\Services\Admin;

use App\Models\PaymentTransaction;
use App\Models\Subscription;
use App\Support\CurrencyTotals;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;

class BillingHistoryRows
{
    /** @param  Collection<int, PaymentTransaction>  $transactions */
    public static function from(Collection $transactions): Collection
    {
        $periodEnds = Subscription::whereIn('id', $transactions->pluck('subscription_id')->filter()->unique()->values())
            ->pluck('end_date', 'id');

        return $transactions->map(function (PaymentTransaction $txn) use ($periodEnds) {
            $metadata = $txn->metadata ?? [];
            $periodEnd = $txn->subscription_id ? ($periodEnds[$txn->subscription_id] ?? null) : null;

            return [
                'id' => $txn->id,
                'date' => $txn->created_at->format('M j, Y'),
                'desc' => ($metadata['plan_name'] ?? 'Subscription').' Plan',
                'amount' => CurrencyTotals::format($txn->currency, (float) $txn->amount),
                'status' => ucfirst($txn->status),
                'reference' => $txn->provider_reference,
                'receipt_url' => $metadata['verification_data']['receipt_url'] ?? null,
                'billing_cycle' => $metadata['billing_cycle'] ?? $metadata['interval'] ?? null,
                'payment_method' => $metadata['payment_method'] ?? $metadata['verification_data']['channel'] ?? ($txn->provider === 'bank_transfer' ? 'transfer' : null),
                'period_end' => $periodEnd ? Carbon::parse($periodEnd)->format('Y-m-d') : null,
            ];
        });
    }
}
