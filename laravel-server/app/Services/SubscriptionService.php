<?php

namespace App\Services;

use App\Models\Coupon;
use App\Models\CouponUsage;
use App\Models\Store;
use App\Models\Subscription;
use App\Models\SystemConfig;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class SubscriptionService
{
    /**
     * Create a trial subscription for a user
     */
    public function createTrial(User $user)
    {
        $config = SystemConfig::getVal('subscription_plans', []);
        $trialDays = $config['trial_days'] ?? 7;
        $trialPlan = $config['trial_plan'] ?? 'pro';

        return Subscription::create([
            'user_id' => $user->id,
            'plan_name' => $trialPlan,
            'start_date' => now(),
            'end_date' => now()->addDays($trialDays),
            'status' => 'active',
            'license_key' => 'DRX-TRIAL-'.strtoupper(Str::random(12)),
            'is_trial' => true,
        ]);
    }

    /**
     * Get the owner of the subscription for a user (staff inherit from store owner)
     */
    public function getSubscriptionOwner(User $user)
    {
        // If the user owns a store, they are an owner
        if ($user->store()->exists()) {
            return $user;
        }

        // If the user is staff, they have a store_id
        if ($user->store_id) {
            $store = Store::find($user->store_id);
            if ($store && $store->user_id) {
                return User::find($store->user_id) ?? $user;
            }
        }

        return $user;
    }

    /**
     * The subscription row that governs $owner's account RIGHT NOW: their
     * current active+not-expired subscription, or — if none — the most
     * recently active one PROVIDED it's still within the configured grace
     * period past its end_date (trials get no grace and drop to free the
     * moment they end). Returns null (meaning: treat as 'free')
     * only once even the grace window has elapsed.
     *
     * Shared by hasFeature()/checkLimit()/enforceStaffLimits()/
     * StoreSummaryController so every one of them agrees on which tier an
     * account is actually on during a lapsed-but-still-in-grace renewal —
     * before this was factored out, only hasFeature() had the grace-period
     * fallback, so checkLimit()/enforceStaffLimits() dropped straight to
     * 'free' the moment end_date passed even though hasFeature() still
     * granted paid features for the very same account, and
     * enforceStaffLimits() (called on every sync request) actively
     * deactivated staff and sent suspension notifications for accounts
     * merely mid-renewal.
     */
    public function resolveEffectiveSubscription(User $owner): ?Subscription
    {
        $sub = $owner->subscriptions()->inEffect()->where('end_date', '>', now())->latest()->first();

        if (! $sub) {
            $systemConfig = SystemConfig::getVal('subscription_plans', []);
            $graceDays = $systemConfig['grace_period_days'] ?? 1;
            $sub = $owner->subscriptions()->inEffect()->where('is_trial', false)->where('end_date', '>', now()->subDays($graceDays))->latest()->first();
        }

        return $sub;
    }

    public function scheduledSubscription(User $owner): ?Subscription
    {
        return $owner->subscriptions()->notYetStarted()->orderBy('start_date')->first();
    }

    /**
     * $owner's lifecycle state for the admin worklists, derived from
     * resolveEffectiveSubscription() so the panel and the application can
     * never disagree about who is subscribed. See laravel-server/AGENTS.md.
     */
    public function subscriptionState(User $owner): string
    {
        return $this->effectiveSubscriptionWithState($owner)['state'];
    }

    /**
     * The same answer as subscriptionState(), paired with the row it was
     * derived from, so a caller that needs both does not resolve twice.
     *
     * @return array{subscription: ?Subscription, state: string}
     */
    public function effectiveSubscriptionWithState(User $owner): array
    {
        $effective = $this->resolveEffectiveSubscription($owner);

        if ($effective) {
            $state = $effective->end_date->isPast()
                ? 'in_grace'
                : ($effective->is_trial ? 'trialing' : 'active');

            return ['subscription' => $effective, 'state' => $state];
        }

        return [
            'subscription' => null,
            'state' => $owner->subscriptions()->exists() ? 'lapsed' : 'none',
        ];
    }

    /**
     * The plan name $owner is effectively on right now, per
     * resolveEffectiveSubscription() above (grace-period aware), or
     * 'free' if neither an active nor a still-in-grace subscription exists.
     */
    public function resolveEffectivePlan(User $owner): string
    {
        $sub = $this->resolveEffectiveSubscription($owner);

        return $sub ? $sub->plan_name : 'free';
    }

    /**
     * Check if a user has access to a specific feature
     */
    public function hasFeature(User $user, $feature)
    {
        $owner = $this->getSubscriptionOwner($user);
        $plan = $this->resolveEffectivePlan($owner);

        $systemConfig = SystemConfig::getVal('subscription_plans', []);
        $features = $systemConfig['tiers'][$plan]['features'] ?? [];

        if (array_key_exists($feature, $features)) {
            return (bool) $features[$feature];
        }

        // The flag key is genuinely absent from SystemConfig (as opposed to
        // present-but-false) — on a deployment whose config predates this
        // feature, fall back to the same pro/enterprise default
        // StoreSummaryController::sendSummary() and SendEndOfDaySummaries
        // agree on, rather than silently withholding it platform-wide.
        if ($feature === 'daily_summary_email') {
            return in_array($plan, ['pro', 'enterprise'], true);
        }

        return false;
    }

    /**
     * Check if a user is within their limits
     */
    public function checkLimit(User $user, $type)
    {
        $owner = $this->getSubscriptionOwner($user);
        $plan = $this->resolveEffectivePlan($owner);
        $systemConfig = SystemConfig::getVal('subscription_plans', []);
        $limit = $systemConfig['tiers'][$plan]['limits'][$type] ?? 0;

        if ($limit === -1) {
            return true;
        } // unlimited

        $current = 0;
        switch ($type) {
            case 'stores':
                $current = $owner->store()->count();
                break;
            case 'staff':
                $storeIds = Store::where('user_id', $owner->id)->pluck('id');
                // Only active staff count against the quota — a
                // deactivated row (possibly one enforceStaffLimits() itself
                // suspended on an earlier downgrade) shouldn't keep
                // inflating usage against the very quota it was excluded
                // from to respect in the first place, permanently blocking
                // reactivation/new hires even after upgrading back.
                $current = User::whereIn('store_id', $storeIds)->where('is_active', true)->count();
                break;
        }

        return $current < $limit;
    }

    /**
     * Enforces staff limits on downgrade
     */
    public function enforceStaffLimits(User $owner)
    {
        $plan = $this->resolveEffectivePlan($owner);

        $systemConfig = SystemConfig::getVal('subscription_plans', []);
        $limit = $systemConfig['tiers'][$plan]['limits']['staff'] ?? 0;

        $storeIds = Store::where('user_id', $owner->id)->pluck('id');

        if ($limit === -1) {
            return;
        }

        // Find active staff (exclude the owner who has no store_id or different role)
        $activeStaff = User::whereIn('store_id', $storeIds)
            ->where('is_active', true)
            ->orderBy('created_at', 'asc') // Keep oldest staff active
            ->get();

        if ($activeStaff->count() > $limit) {
            $excessCount = $activeStaff->count() - $limit;

            // Deactivate excess staff
            $deactivateIds = $activeStaff->slice($limit)->pluck('id');
            User::whereIn('id', $deactivateIds)->update([
                'is_active' => false,
                '_version' => DB::raw('COALESCE(_version, 0) + 1'),
            ]);

            // Create a warning notification for the owner
            \App\Models\Notification::create([
                'user_id' => $owner->id,
                'title' => 'Staff Accounts Suspended',
                'message' => 'Your store was transitioned to the '.ucfirst($plan)." plan. To respect your user limit, {$excessCount} of your staff accounts have been temporarily deactivated. Upgrade to reactivate them.",
                'type' => 'warning',
                'is_read' => false,
            ]);
        }
    }

    /**
     * Validate a coupon code for a user and plan
     */
    public function validateCoupon(User $user, string $code, ?string $planName = null, ?string $interval = null)
    {
        $coupon = Coupon::where('code', $code)->first();

        if (! $coupon) {
            return ['valid' => false, 'message' => 'Invalid coupon code'];
        }

        $owner = $this->getSubscriptionOwner($user);

        if (! $coupon->isValidForUser($owner)) {
            return ['valid' => false, 'message' => 'Coupon is not valid or has exceeded usage limits'];
        }

        if ($planName && $interval) {
            if (! $coupon->isValidForPlan($planName, $interval)) {
                return ['valid' => false, 'message' => 'Coupon is not valid for this plan or billing interval'];
            }
        }

        return [
            'valid' => true,
            'coupon' => clone $coupon,
        ];
    }

    /**
     * validateCoupon() plus the write that makes the answer binding: the
     * usage row is created inside a transaction holding a lock on the coupon
     * row, so two concurrent checkouts can't both pass a limit check against
     * the same zero count. Returns the reservation's id for the caller to
     * link to a subscription (attachCouponUsageToSubscription) or release
     * (releaseCouponUsage) if the checkout never completes. See
     * laravel-server/AGENTS.md's coupon-reservation section.
     */
    public function reserveCoupon(User $user, string $code, ?string $planName = null, ?string $interval = null): array
    {
        return \Illuminate\Support\Facades\DB::transaction(function () use ($user, $code, $planName, $interval) {
            $locked = Coupon::where('code', $code)->lockForUpdate()->first();

            if (! $locked) {
                return ['valid' => false, 'message' => 'Invalid coupon code'];
            }

            $result = $this->validateCoupon($user, $code, $planName, $interval);

            if (! $result['valid']) {
                return $result;
            }

            $usage = $this->recordCouponUsage($locked, $user);

            return [
                'valid' => true,
                'coupon' => $result['coupon'],
                'usage_id' => $usage->id,
            ];
        });
    }

    public function attachCouponUsageToSubscription(?string $usageId, Subscription $subscription): void
    {
        if (! $usageId) {
            return;
        }

        CouponUsage::where('id', $usageId)->update(['subscription_id' => $subscription->id]);
    }

    public function releaseCouponUsage(?string $usageId): void
    {
        if (! $usageId) {
            return;
        }

        CouponUsage::where('id', $usageId)->delete();
    }

    /**
     * Record a coupon usage
     */
    public function recordCouponUsage(Coupon $coupon, User $user, ?Subscription $subscription = null)
    {
        $owner = $this->getSubscriptionOwner($user);

        return CouponUsage::create([
            'coupon_id' => $coupon->id,
            'user_id' => $owner->id,
            'subscription_id' => $subscription ? $subscription->id : null,
            'used_at' => now(),
        ]);
    }
}
