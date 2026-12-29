<?php

namespace App\Services\Admin;

use App\Http\Controllers\Api\AccountManagerController;
use App\Models\ActivityLog;
use App\Models\Store;
use App\Models\Storefront;
use App\Models\Subscription;
use App\Models\User;
use App\Services\Admin\Concerns\ResolvesDeviceLabels;
use App\Services\Admin\StoreList\PhoneSearch;
use App\Services\Admin\StoreList\PlanSummary;
use App\Services\Admin\StoreList\StoreBillingSummary;
use App\Services\Admin\StoreList\SupportLogins;
use App\Services\Admin\StoreOverview\StoreSalesOverview;
use App\Services\Admin\StoreStatus\StoreOperatingStatus;
use App\Services\Admin\StoreStatus\StoreSyncState;
use App\Services\Storefront\StorefrontEntitlements;
use App\Services\SubscriptionService;
use App\Support\CurrencyTotals;
use App\Support\StorefrontLocales;
use App\Support\StorefrontThemes;

class AdminStoreDetailService
{
    use ResolvesDeviceLabels;

    private const RECENT_ACTIVITY_LIMIT = 8;

    private const RECENT_TRANSACTION_LIMIT = 5;

    public function __construct(
        private AdminStoreService $adminStoreService,
        private AdminStoreMetricsService $metricsService,
        private AdminStoreOperationalMetricsService $operationalMetricsService,
        private StorefrontEntitlements $entitlements,
        private StoreSyncState $syncState,
        private StoreOperatingStatus $operatingStatus,
        private StoreSalesOverview $salesOverview,
    ) {}

    public function getStoreDetail(string $storeId, bool $includeRevenue = false, bool $includeSyncState = false, bool $includeBilling = false): ?array
    {
        $store = Store::withTrashed()
            ->with(['user'])
            ->addSelect(['total_revenue' => AdminStoreService::revenueSubquery()])
            ->find($storeId);

        if (! $store) {
            return null;
        }

        $owner = $store->user;
        $storefront = Storefront::where('user_id', $store->user_id)->first();
        $manager = AccountManagerController::resolveFor($owner);
        $lastSyncAt = $this->operationalMetricsService->clampToNow($store->last_sync_at);
        $operationalMetrics = $this->operationalMetricsService->operationalMetrics($store);
        $syncInputs = $this->syncState->inputs($store);
        $syncState = $this->syncState->forStore($store, $syncInputs);

        $operatingStatus = $this->operatingStatus->forStore($store, $syncInputs, $syncState);

        if ($includeSyncState) {
            $operationalMetrics['sync_state'] = $syncState;
        }

        $payload = [
            'id' => $store->id,
            'name' => $store->name,
            'store_slug' => $store->store_slug,
            'store_type' => $store->store_type,
            'address' => $store->address,
            'phone' => $store->phone,
            'email' => $store->email,
            'location' => $store->location,
            'currency' => $store->currency ?: 'NGN',
            'timezone' => $store->timezone ?: 'UTC',
            'vat_percentage' => $store->vat_percentage,
            'pcn_license' => $store->pcn_license,
            'registration_number' => $store->registration_number,
            'status' => $store->status ?: 'Active',
            'suspension_reason' => $store->suspension_reason,
            'is_demo' => (bool) $store->is_demo,
            'created_at' => $store->created_at?->format('M d, Y'),
            'registered_at' => $store->created_at?->toIso8601String(),
            'owner' => $this->ownerPayload($owner),
            'owner_whatsapp' => PhoneSearch::international(filled($owner?->phone) ? $owner->phone : $store->phone, $store->currency ?: CurrencyTotals::FALLBACK_CURRENCY),
            'subscription' => $this->subscriptionPayload($owner),
            'on_trial' => $owner !== null && $owner->subscriptions()->activeTrial()->exists(),
            'plan_summary' => $this->planSummary($owner),
            'support_access' => SupportLogins::access($store, auth()->id()),
            'owner_store_count' => $owner ? Store::where('user_id', $owner->id)->count() : 0,
            'account_manager' => $manager ? [
                'id' => $manager->id,
                'name' => trim("{$manager->first_name} {$manager->last_name}"),
                'email' => $manager->email,
            ] : null,
            'account_manager_is_explicit' => (bool) ($owner?->account_manager_id),
            'sync' => [
                'device_id' => $store->device_id,
                'device_label' => $this->deviceLabel($store->id, $store->device_id),
                'auto_sync_enabled' => (bool) $store->auto_sync_enabled,
                'auto_sync_interval' => $store->auto_sync_interval,
                'last_sync_at' => $lastSyncAt?->toIso8601String(),
                'last_sync_human' => $lastSyncAt ? $lastSyncAt->diffForHumans() : 'Never',
            ],
            'storefront' => [
                'online_store_enabled' => (bool) $store->online_store_enabled,
                ...$this->optInState($store, $storefront),
                'store_slug' => $store->store_slug,
                'brand_slug' => $storefront?->slug,
                'branch_slug' => app(\App\Services\Storefront\StorefrontBranchSlugs::class)->existing($store),
                'pending_rebuild' => $store->storefront_dirty_at !== null || $storefront?->style_dirty_at !== null,
                'dirty_since' => ($store->storefront_dirty_at ?? $storefront?->style_dirty_at)?->diffForHumans(),
                'theme' => $storefront->theme ?? StorefrontThemes::DEFAULT,
                'available_themes' => StorefrontThemes::IDS,
                'owner_style_enabled' => (bool) $storefront?->owner_style_enabled,
                'locale' => $storefront->locale ?? StorefrontLocales::DEFAULT,
                'enabled_locales' => $storefront->enabled_locales ?? [$storefront->locale ?? StorefrontLocales::DEFAULT],
                'accent' => $storefront?->accent,
                'tagline' => $storefront?->tagline,
                'whatsapp' => $storefront?->whatsapp,
                'pickup_minutes' => $storefront?->pickup_minutes,
                'payment_instructions' => $storefront?->payment_instructions,
                'delivery_available' => (bool) $storefront?->delivery_available,
                'delivery_note' => $storefront?->delivery_note,
                'pay_on_delivery' => (bool) $storefront?->pay_on_delivery,
                'show_services' => (bool) $storefront?->show_services,
                'opening_hours' => $storefront?->opening_hours,
                'logo_url' => $storefront->logo_url ?? $store->logo_url,
            ],
            'payments' => [
                'paystack_connected' => ! empty($store->paystack_subaccount_code),
                'subaccount_code' => $store->paystack_subaccount_code,
                'bank_code' => $store->paystack_bank_code,
                'account_number_last4' => $store->paystack_account_number_last4,
                'require_payment_account' => (bool) $store->require_payment_account,
                'enabled_payment_methods' => is_array($store->enabled_payment_methods)
                    ? array_values($store->enabled_payment_methods)
                    : [],
            ],
            'is_archived' => $store->trashed(),
            'archived_at' => $store->deleted_at?->format('M d, Y'),
            'deletion_reason' => $store->deletion_reason,
            'counts' => $this->countsPayload($store, $operationalMetrics),
            'operational_metrics' => $operationalMetrics,
            'operating_status' => $operatingStatus,
            'overview' => $this->salesOverview->forStore($store, $operatingStatus['contact_at'], $includeRevenue, (float) $operationalMetrics['stock_value_raw']),
            'recent_activity' => $this->recentActivity($store->id),
        ];

        if ($includeRevenue) {
            $payload['revenue'] = CurrencyTotals::format($store->currency, (float) ($store->total_revenue ?? 0));
            $payload['business_metrics'] = $this->metricsService->businessMetrics($store);
            $payload['recent_transactions'] = collect(
                $this->adminStoreService->getBillingHistoryForStore($storeId)['transactions'] ?? []
            )->take(self::RECENT_TRANSACTION_LIMIT)->values();
        }

        if ($includeBilling) {
            $payload['billing_summary'] = StoreBillingSummary::forOwner($owner);
        }

        return $payload;
    }

    private function ownerPayload(?User $owner): ?array
    {
        if (! $owner) {
            return null;
        }

        return [
            'id' => $owner->id,
            'name' => trim("{$owner->first_name} {$owner->last_name}"),
            'first_name' => $owner->first_name,
            'last_name' => $owner->last_name,
            'email' => $owner->email,
            'phone' => $owner->phone,
            'role' => $owner->role,
            'status' => $owner->is_active ? 'Active' : 'Inactive',
            'last_login_human' => $owner->last_login_at?->diffForHumans() ?? 'Never',
            'joined_at' => $owner->created_at?->format('M d, Y'),
            'deletion_requested' => $owner->deletion_requested_at !== null,
        ];
    }

    private function subscriptionPayload(?User $owner): ?array
    {
        if (! $owner) {
            return null;
        }

        $subscription = Subscription::where('user_id', $owner->id)
            ->excludingNotYetStarted()
            ->orderByDesc('created_at')
            ->first();

        if (! $subscription) {
            return null;
        }

        return [
            'plan' => $subscription->plan_name,
            'status' => $this->lifecycleStatus($owner, $subscription),
            'is_trial' => (bool) $subscription->is_trial,
            'start_date' => $subscription->start_date->format('M d, Y'),
            'end_date' => $subscription->end_date->format('M d, Y'),
            'days_remaining' => (int) max(0, ceil(now()->diffInDays($subscription->end_date, false))),
            'scheduled' => $this->scheduledPayload($owner),
        ];
    }

    private function scheduledPayload(User $owner): ?array
    {
        $scheduled = app(SubscriptionService::class)->scheduledSubscription($owner);

        return $scheduled ? [
            'plan' => $scheduled->plan_name,
            'start_date' => $scheduled->start_date->toIso8601String(),
            'end_date' => $scheduled->end_date->toIso8601String(),
        ] : null;
    }

    /** @return array{name: string, state: string, is_trial: bool, ends_at: ?string, paid_to: ?string, billing_cycle: ?string} */
    private function planSummary(?User $owner): array
    {
        $plan = PlanSummary::from(
            $owner ? app(SubscriptionService::class)->effectiveSubscriptionWithState($owner) : ['subscription' => null, 'state' => 'none'],
            $owner,
        );

        return [
            ...$plan,
            'ends_at' => $plan['ends_at']?->toIso8601String(),
            'paid_to' => $owner ? ManualPlanActivation::paidTo($owner)?->toIso8601String() : null,
            'billing_cycle' => StoreBillingSummary::billingCycle($owner),
        ];
    }

    private function lifecycleStatus(User $owner, Subscription $subscription): string
    {
        $governs = app(SubscriptionService::class)->resolveEffectiveSubscription($owner)?->id === $subscription->id;

        if ($subscription->status === Subscription::SCHEDULED && $governs) {
            return 'active';
        }

        return $subscription->status === 'active' && $subscription->end_date->isPast() && ! $governs ? 'expired' : $subscription->status;
    }

    private function countsPayload(Store $store, array $operationalMetrics): array
    {
        return [
            'staff' => SupportLogins::staffOf($store)->count(),
            'products' => $operationalMetrics['inventory']['products'],
            'customers' => $operationalMetrics['inventory']['customers'],
            'sales' => $this->metricsService->salesQuery($store)->count(),
            'stock_value' => $operationalMetrics['stock_value'],
        ];
    }

    private function recentActivity(string $storeId)
    {
        return ActivityLog::where('store_id', $storeId)
            ->visibleToCurrentOperator()
            ->with('user:id,first_name,last_name')
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->limit(self::RECENT_ACTIVITY_LIMIT)
            ->get()
            ->map(fn (ActivityLog $log) => [
                'id' => $log->id,
                'action' => $log->action,
                'description' => $log->description,
                'status' => null,
                'actor' => $log->user ? trim("{$log->user->first_name} {$log->user->last_name}") : null,
                'at' => $log->created_at?->diffForHumans(),
            ]);
    }

    /**
     * @return array{opt_in_required: bool, opted_in_at: string|null, opted_in_by: string|null, storefront_live: bool}
     */
    private function optInState(Store $store, ?Storefront $storefront): array
    {
        $owner = User::find($store->user_id);

        return [
            'opt_in_required' => $owner !== null && $this->entitlements->requiresOwnerOptIn($this->entitlements->effectivePlan($owner)),
            'opted_in_at' => $storefront?->owner_opted_in_at?->toIso8601String(),
            'opted_in_by' => $storefront?->opted_in_by,
            'storefront_live' => (bool) $store->online_store_enabled && $this->entitlements->forStore($store)['storefront_enabled'],
        ];
    }
}
