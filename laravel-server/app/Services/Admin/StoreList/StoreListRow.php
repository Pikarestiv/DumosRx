<?php

namespace App\Services\Admin\StoreList;

use App\Http\Controllers\Api\AccountManagerController;
use App\Models\Store;
use App\Models\StoreStatusSnapshot;
use App\Models\User;
use App\Services\Admin\StoreStatus\StoreStatusListFields;
use App\Services\SubscriptionService;
use App\Support\CurrencyTotals;

final class StoreListRow
{
    public function __construct(private SubscriptionService $subscriptions) {}

    /** @return array<string, mixed> */
    public function toArray(Store $store, bool $includeRevenue, ?string $deviceLabel): array
    {
        $owner = $store->user;
        $manager = AccountManagerController::resolveFor($owner);
        $snapshot = $store->relationLoaded('statusSnapshot') ? $store->statusSnapshot : null;
        $snapshot = $snapshot instanceof StoreStatusSnapshot ? $snapshot : null;
        $phone = filled($owner?->phone) ? $owner->phone : (filled($store->phone) ? $store->phone : null);
        $currency = $store->currency ?: CurrencyTotals::FALLBACK_CURRENCY;

        $payload = [
            'id' => $store->id,
            'name' => $store->name,
            'location' => $store->location,
            'owner' => $owner ? $owner->first_name.' '.$owner->last_name : 'N/A',
            'owner_id' => $owner?->id,
            'owner_phone' => $phone,
            'owner_whatsapp' => PhoneSearch::international($phone, $currency),
            'owner_has_email' => filled($owner?->email),
            'owner_store_count' => (int) ($store->owner_store_count ?? 0),
            'email' => $owner ? $owner->email : 'N/A',
            'plan' => $owner?->subscriptions->sortByDesc('created_at')->first()->plan_name ?? 'free',
            'subscription' => $this->subscription($owner),
            'status' => $store->status ?: 'Active',
            'stores' => 1,
            'date' => $store->created_at->format('M d, Y'),
            'is_demo' => (bool) $store->is_demo,
            'currency' => $currency,
            'device_id' => $store->device_id,
            'device_label' => $deviceLabel,
            'is_archived' => $store->deleted_at !== null,
            'archived_at' => $store->deleted_at?->format('M d, Y'),
            'account_manager' => $manager ? [
                'id' => $manager->id,
                'name' => trim("{$manager->first_name} {$manager->last_name}"),
            ] : null,
            'account_manager_is_explicit' => (bool) ($owner?->account_manager_id),
            'operating_status' => StoreStatusListFields::row($store),
            'products_count' => $snapshot?->products_count,
            'sales_30d_count' => $snapshot?->sales_30d_count,
        ];

        if ($includeRevenue) {
            $payload['revenue'] = CurrencyTotals::format($currency, (float) ($store->total_revenue ?? 0));
            $payload['sales_30d_amount'] = self::money($currency, $snapshot?->sales_30d_amount);
            $payload['stock_at_cost'] = self::money($currency, $snapshot?->stock_at_cost);
        }

        return $payload;
    }

    /** @return array{name: string, state: string, is_trial: bool, ends_at: ?string, overdue_days: ?int} */
    private function subscription(?User $owner): array
    {
        $resolved = $owner ? $this->subscriptions->effectiveSubscriptionWithState($owner) : ['subscription' => null, 'state' => 'none'];
        $state = $resolved['state'];
        $subscription = $resolved['subscription']
            ?? ($state === 'lapsed' ? $owner?->subscriptions->sortByDesc('end_date')->first() : null);
        $endsAt = $subscription?->end_date;

        return [
            'name' => $subscription->plan_name ?? 'free',
            'state' => $state,
            'is_trial' => (bool) ($subscription?->is_trial),
            'ends_at' => $endsAt?->toIso8601String(),
            'overdue_days' => in_array($state, ['in_grace', 'lapsed'], true) && $endsAt?->isPast()
                ? (int) floor($endsAt->diffInDays(now(), true))
                : null,
        ];
    }

    private static function money(string $currency, ?float $amount): ?string
    {
        return $amount === null ? null : CurrencyTotals::format($currency, $amount);
    }
}
