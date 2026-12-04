<?php

namespace App\Services\Admin;

use App\Models\ActivityLog;
use App\Models\Notification;
use App\Models\PaymentTransaction;
use App\Models\Role;
use App\Models\Store;
use App\Models\Subscription;
use App\Models\User;
use App\Services\Admin\Concerns\ResolvesDeviceLabels;
use App\Services\Admin\Concerns\ResolvesTrialDuration;
use App\Services\Admin\Filters\StoreListFilters;
use App\Services\Admin\Support\ListSortResolver;
use App\Services\Referral\ReferralRewardService;
use App\Support\SyncRowStamp;
use App\Support\TokenLifetime;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;

/**
 * Store-domain admin actions: the platform-wide stores list, registering a
 * store on a customer's behalf, suspend/unsuspend, demo flagging, trial
 * grants, billing history, account-manager assignment, and impersonation.
 * Split out of the original AdminService, alongside AdminUserService and the
 * AdminSummary/Health/Catalog/Activity services, so each admin sub-domain
 * owns a service roughly the size of the others.
 */
class AdminStoreService
{
    use ResolvesDeviceLabels;
    use ResolvesTrialDuration;

    /**
     * Admin-scoped equivalent of SubscriptionController::billingHistory,
     * which is store-owner-self-service (scoped to Auth::id(), the
     * currently-authenticated user's own subscriptions/transactions) and
     * therefore unusable by a superadmin viewing an arbitrary other store.
     * Same underlying PaymentTransaction query, but scoped to the given
     * store's owner (Store::user_id — "the user who owns this store",
     * distinct from staff assigned via users.store_id) instead of the
     * authenticated user.
     *
     * Returns null if no store with this id exists, so the controller can
     * 404 instead of silently returning an empty transaction list.
     */
    public function getBillingHistoryForStore(string $storeId): ?array
    {
        $store = Store::find($storeId);
        if (! $store) {
            return null;
        }

        $ownerId = $store->user_id;

        $subscriptionIds = Subscription::where('user_id', $ownerId)->pluck('id');

        $transactions = PaymentTransaction::whereIn('subscription_id', $subscriptionIds)
            ->orWhere('metadata->user_id', $ownerId)
            ->orderBy('created_at', 'desc')
            ->get()
            ->map(function ($txn) {
                return [
                    'id' => $txn->id,
                    'date' => $txn->created_at->format('M j, Y'),
                    'desc' => ($txn->metadata['plan_name'] ?? 'Subscription').' Plan',
                    'amount' => '₦'.number_format((float) $txn->amount, 0),
                    'status' => ucfirst($txn->status),
                    'reference' => $txn->provider_reference,
                    'receipt_url' => $txn->metadata['verification_data']['receipt_url'] ?? null,
                ];
            });

        return [
            'store_id' => $store->id,
            'store_name' => $store->name,
            'transactions' => $transactions,
        ];
    }

    /** Shared by the fleet list and AdminStoreDetailService so both quote the
     * same revenue figure. See getStores() for why it is a correlated
     * subquery with a legacy cashier fallback rather than withSum('sales').
     * whereNull('deleted_at') stands in for the SoftDeletes global scope that
     * DB::table() bypasses — see AGENTS.md's admin-revenue section. */
    public static function revenueSubquery()
    {
        return DB::table('sales')
            ->selectRaw('COALESCE(SUM(sales.total_amount), 0)')
            ->whereNull('sales.deleted_at')
            ->where(function ($q) {
                $q->whereColumn('sales.store_id', 'stores.id')
                    ->orWhere(function ($fallback) {
                        $fallback->whereNull('sales.store_id')
                            ->where(function ($cashierMatch) {
                                $cashierMatch->whereColumn('sales.cashier_id', 'stores.user_id')
                                    ->orWhereIn('sales.cashier_id', function ($staffIds) {
                                        $staffIds->select('id')
                                            ->from('users')
                                            ->whereColumn('users.store_id', 'stores.id');
                                    });
                            });
                    });
            });
    }

    public function getStores(StoreListFilters $filters)
    {
        // Correlated subquery instead of a plain withSum('sales', ...), for
        // two reasons:
        //
        // 1. No payment_status filter, matching every other revenue figure
        //    in the app (the platform-wide total above, and the store
        //    owner's own dashboard in DashboardService). Filtering to only
        //    'completed' here silently dropped pending and partial-payment
        //    credit sales (a real, actively-used status; see the sales
        //    payment_status enum migration).
        //
        // 2. Sales are matched by sales.store_id when present (the
        //    sync-populated, unambiguous scoping; see Store::sales()'s
        //    doc comment), falling back to the legacy cashier-based match
        //    (store staff, or the store owner's own sales) only for rows
        //    synced before the store_id column existed and still null.
        //    Without this fallback, a store's revenue depends entirely on
        //    whether Sale::sales() alone is used, which used to miss
        //    every owner-rung-up sale outright.
        $query = Store::with(['user.subscriptions', 'user.accountManager', 'user.registeredBy'])
            ->addSelect(['total_revenue' => self::revenueSubquery()]);

        if ($filters->archived === 'only') {
            $query->onlyTrashed();
        } elseif ($filters->archived === 'all') {
            $query->withTrashed();
        }

        if ($filters->demo === 'only') {
            $query->where('is_demo', true);
        } elseif ($filters->demo === 'exclude') {
            $query->where('is_demo', false);
        }

        if ($filters->search) {
            $query->where(function ($q) use ($filters) {
                $q->where('name', 'like', "%{$filters->search}%")
                    ->orWhere('id', 'like', "%{$filters->search}%")
                    ->orWhere('device_id', 'like', "%{$filters->search}%")
                    ->orWhereHas('user', function ($uq) use ($filters) {
                        $uq->where('first_name', 'like', "%{$filters->search}%")
                            ->orWhere('last_name', 'like', "%{$filters->search}%")
                            ->orWhere('email', 'like', "%{$filters->search}%");
                    });
            });
        }

        if ($filters->status && $filters->status !== 'all') {
            $query->whereRaw('LOWER(COALESCE(status, ?)) = ?', ['', strtolower($filters->status)]);
        }

        if ($filters->plan && $filters->plan !== 'all') {
            $query->whereHas('user.subscriptions', function ($sq) use ($filters) {
                $sq->where('status', 'active')
                    ->where('end_date', '>', now())
                    ->where('plan_name', $filters->plan);
            });
        }

        $sortColumns = ListSortResolver::storeColumns($filters->sort);

        if ($sortColumns === []) {
            $query->latest();
        } else {
            $direction = ListSortResolver::direction($filters->direction);
            foreach ($sortColumns as $column) {
                $query->orderBy($column, $direction);
            }
            $query->orderBy('stores.id');
        }

        $paginator = $query->paginate(10, ['*'], 'page', $filters->page);
        $deviceLabels = $this->deviceLabelsForStores($paginator->items());

        return [
            'data' => collect($paginator->items())->map(function ($store) use ($filters, $deviceLabels) {
                $plan = 'free';
                if ($store->user && $store->user->subscriptions->isNotEmpty()) {
                    $sub = $store->user->subscriptions->sortByDesc('created_at')->first();
                    $plan = $sub->plan_name;
                }

                $manager = \App\Http\Controllers\Api\AccountManagerController::resolveFor($store->user);

                $payload = [
                    'id' => $store->id,
                    'name' => $store->name,
                    'owner' => $store->user ? $store->user->first_name.' '.$store->user->last_name : 'N/A',
                    'email' => $store->user ? $store->user->email : 'N/A',
                    'plan' => $plan,
                    'status' => $store->status ?: 'Active',
                    'stores' => 1,
                    'date' => $store->created_at->format('M d, Y'),
                    'is_demo' => (bool) $store->is_demo,
                    'device_id' => $store->device_id,
                    'device_label' => $this->storeRowLabel($deviceLabels, $store),
                    'is_archived' => $store->deleted_at !== null,
                    'archived_at' => $store->deleted_at?->format('M d, Y'),
                    'account_manager' => $manager ? [
                        'id' => $manager->id,
                        'name' => trim("{$manager->first_name} {$manager->last_name}"),
                    ] : null,
                    // Whether account_manager above came from an explicit
                    // reassignment vs. falling back to registered_by_id/the
                    // platform default - lets the admin UI show "(default)"
                    // instead of implying every store was manually assigned.
                    'account_manager_is_explicit' => (bool) ($store->user?->account_manager_id),
                ];

                if ($filters->includeRevenue) {
                    $payload['revenue'] = '₦'.number_format($store->total_revenue ?? 0);
                }

                return $payload;
            }),
            'meta' => [
                'current_page' => $paginator->currentPage(),
                'last_page' => $paginator->lastPage(),
                'total' => $paginator->total(),
                'per_page' => $paginator->perPage(),
            ],
        ];
    }

    /**
     * The stores a given platform user personally registered (their owner's
     * users.registered_by_id points at that user), for the scoped "My Stores"
     * view platform_admin/agent get in place of the super_admin-only fleet
     * list. Deliberately leaner than getStores(): no revenue figures, which
     * these roles are not meant to see.
     */
    public function getStoresRegisteredBy(string $registeredById, $page = 1, $search = null)
    {
        $query = Store::with(['user.subscriptions'])
            ->whereHas('user', fn ($q) => $q->where('registered_by_id', $registeredById));

        if ($search) {
            $query->where(function ($q) use ($search) {
                $q->where('name', 'like', "%{$search}%")
                    ->orWhereHas('user', function ($uq) use ($search) {
                        $uq->where('first_name', 'like', "%{$search}%")
                            ->orWhere('last_name', 'like', "%{$search}%")
                            ->orWhere('email', 'like', "%{$search}%");
                    });
            });
        }

        $paginator = $query->latest()->paginate(10, ['*'], 'page', $page);
        $deviceLabels = $this->deviceLabelsForStores($paginator->items());

        return [
            'data' => collect($paginator->items())->map(function ($store) use ($deviceLabels) {
                $subscription = $store->user?->subscriptions->sortByDesc('created_at')->first();

                return [
                    'id' => $store->id,
                    'name' => $store->name,
                    'owner' => $store->user ? $store->user->first_name.' '.$store->user->last_name : 'N/A',
                    'email' => $store->user ? $store->user->email : 'N/A',
                    'phone' => $store->user?->phone,
                    'plan' => $subscription->plan_name ?? 'free',
                    'plan_status' => $subscription->status ?? 'none',
                    'plan_ends_at' => $subscription?->end_date?->format('M d, Y'),
                    'status' => $store->status ?: 'Active',
                    'date' => $store->created_at->format('M d, Y'),
                    'is_demo' => (bool) $store->is_demo,
                    'device_id' => $store->device_id,
                    'device_label' => $this->storeRowLabel($deviceLabels, $store),
                ];
            }),
            'meta' => [
                'current_page' => $paginator->currentPage(),
                'last_page' => $paginator->lastPage(),
                'total' => $paginator->total(),
                'per_page' => $paginator->perPage(),
            ],
        ];
    }

    /** Platform staff eligible to be a store's "contact specialist" /
     * account manager - unpaginated (platform headcount is small), unlike
     * AdminUserService::getGlobalUsers() which lists every account on the
     * platform. */
    public function getAccountManagerCandidates()
    {
        return User::whereIn('role', User::PLATFORM_ROLES)
            ->orderBy('first_name')
            ->get(['id', 'first_name', 'last_name', 'email', 'phone', 'role'])
            ->map(fn ($u) => [
                'id' => $u->id,
                'name' => trim("{$u->first_name} {$u->last_name}"),
                'email' => $u->email,
                'phone' => $u->phone,
                'role' => $u->role,
            ]);
    }

    public function registerStore($data, $registeredById = null)
    {
        return DB::transaction(function () use ($data, $registeredById) {
            // Create the owner user with role 'store_owner', matching the role
            // self-serve signup assigns (AuthController::register), so an
            // admin-registered store reads identically to one a customer
            // signed up for themselves. Permissions are the same either way
            // (RolesAndPermissionsSeeder grants 'admin' and 'store_owner'
            // an identical permission set); this only fixes the label.
            $roleObj = Role::where('slug', 'store_owner')->first();
            $user = User::create([
                'first_name' => $data['first_name'],
                'last_name' => $data['last_name'],
                'email' => $data['email'],
                'username' => $data['username'],
                'phone' => $data['phone'],
                'password' => Hash::make($data['password']),
                // Hashed, never stored raw - see User::hashPin().
                'pin' => User::hashPin($data['pin'] ?? null),
                'role' => 'store_owner',
                'role_id' => $roleObj ? $roleObj->id : null,
                'registered_by_id' => $registeredById,
            ]);

            // Create the store
            $store = Store::create([
                'user_id' => $user->id,
                'name' => $data['store_name'],
                'device_id' => 'WEB-'.strtoupper(Str::random(8)),
                'status' => 'Active',
                'auto_sync_enabled' => true,
                'is_demo' => ! empty($data['is_demo']),
            ]);

            // Create trial subscription
            app(\App\Services\SubscriptionService::class)->createTrial($user);

            if ($registeredById) {
                ActivityLog::create([
                    'user_id' => $registeredById,
                    'action' => 'ACCOUNT_REGISTERED_BY_STAFF',
                    'description' => "Registered store account: {$store->name} ({$store->id}) for {$user->email}",
                ]);
            }

            return $store;
        });
    }

    /**
     * Shared by suspendStore/unsuspendStore - toggles status +
     * suspension_reason on the store and is_active on its owner together.
     */
    private function toggleStoreSuspension(string $id, bool $suspend, ?string $reason = null): bool
    {
        return DB::transaction(function () use ($id, $suspend, $reason) {
            $store = Store::findOrFail($id);
            $store->status = $suspend ? Store::STATUS_SUSPENDED : Store::STATUS_ACTIVE;
            $store->suspension_reason = $suspend
                ? ($reason ?: 'Your store account has been suspended for violating our terms of usage. Please contact administrative support.')
                : null;
            $store->save();

            // Also toggle the owner account
            if ($store->user) {
                $store->user->is_active = ! $suspend;
                $store->user->save();
                SyncRowStamp::bump($store->user);
            }

            ActivityLog::create([
                'user_id' => Auth::id(),
                'action' => $suspend ? 'ACCOUNT_SUSPENSION' : 'ACCOUNT_UNSUSPENSION',
                'description' => $suspend
                    ? "Suspended store account: {$store->name} ({$store->id}). Reason: ".($reason ?: 'N/A')
                    : "Unsuspended store account: {$store->name} ({$store->id})",
            ]);

            return true;
        });
    }

    public function suspendStore($id, $reason = null)
    {
        return $this->toggleStoreSuspension($id, true, $reason);
    }

    public function unsuspendStore($id)
    {
        return $this->toggleStoreSuspension($id, false);
    }

    /**
     * Shared by markStoreDemo/unmarkStoreDemo.
     */
    private function toggleStoreDemo(string $id, bool $isDemo): bool
    {
        return DB::transaction(function () use ($id, $isDemo) {
            $store = Store::findOrFail($id);
            $store->is_demo = $isDemo;
            if (! $isDemo) {
                $store->demo_access_key = null;
            }
            $store->save();

            ActivityLog::create([
                'user_id' => Auth::id(),
                'action' => $isDemo ? 'STORE_MARKED_DEMO' : 'STORE_UNMARKED_DEMO',
                'description' => ($isDemo ? 'Marked' : 'Unmarked')." store account as demo: {$store->name} ({$store->id})",
            ]);

            return true;
        });
    }

    public function markStoreDemo($id)
    {
        return $this->toggleStoreDemo($id, true);
    }

    public function unmarkStoreDemo($id)
    {
        return $this->toggleStoreDemo($id, false);
    }

    public function grantTrial($storeId, $plan, $durationString = null, $endDate = null)
    {
        return DB::transaction(function () use ($storeId, $plan, $durationString, $endDate) {
            $store = Store::findOrFail($storeId);
            $user = $store->user;

            if (! $user) {
                throw new \Exception('Store has no owner.');
            }

            $resolvedEndDate = $this->resolveTrialEndDate($durationString, $endDate);

            // Refuse to silently discard remaining time on an existing
            // active (non-trial) subscription that runs past what this
            // trial would cover -- e.g. granting a 14-day goodwill trial
            // must not void the remaining months of an annual plan.
            $wouldShortenExisting = $user->subscriptions()
                ->where('status', 'active')
                ->where('end_date', '>', $resolvedEndDate)
                ->exists();

            if ($wouldShortenExisting) {
                throw new \Exception('Store has an active subscription that extends beyond the requested trial period. Granting this trial would shorten their remaining paid time; extend or cancel it first.');
            }

            // Optional: Mark previous active subscriptions as expired or just leave them
            $user->subscriptions()->where('status', 'active')->update(['status' => 'expired']);

            // Create new trial subscription
            \App\Models\Subscription::create([
                'user_id' => $user->id,
                'plan_name' => strtolower($plan),
                'start_date' => now(),
                'end_date' => $resolvedEndDate,
                'status' => 'active',
                'is_trial' => true,
                'license_key' => 'DRX-TRIAL-'.strtoupper(Str::random(12)),
            ]);

            // Log activity
            $durationLabel = $endDate ? "until {$resolvedEndDate->toDateString()}" : $durationString;
            ActivityLog::create([
                'user_id' => Auth::id(),
                'action' => 'GRANT_FREE_TRIAL',
                'description' => "Granted {$durationLabel} {$plan} Free Trial to {$store->name} ({$store->id})",
            ]);

            Notification::create([
                'user_id' => $user->id,
                'title' => 'Free Trial Granted',
                'message' => "You've been granted a ".ucfirst($plan)." Free Trial, valid until {$resolvedEndDate->format('d/m/Y')}. Enjoy!",
                'type' => 'success',
                'is_read' => false,
            ]);

            return true;
        });
    }

    /**
     * Manually activates a paid (non-trial) subscription for a store, for
     * payments settled outside the automated checkout flow (e.g. bank
     * transfer). Mirrors grantTrial()'s subscription-replacement shape but
     * sets is_trial=false, a normal DRX- license key, and records a
     * PaymentTransaction so the payment shows up in billing history and
     * platform revenue reporting.
     */
    public function activatePaidPlan($storeId, $plan, $billingCycle, $amount, $reference = null, bool $awardReferralReward = false)
    {
        return DB::transaction(function () use ($storeId, $plan, $billingCycle, $amount, $reference, $awardReferralReward) {
            $store = Store::findOrFail($storeId);
            $user = $store->user;

            if (! $user) {
                throw new \Exception('Store has no owner.');
            }

            $endDate = $billingCycle === 'yearly' ? now()->addYear() : now()->addMonth();

            // Same guard as grantTrial(): don't let manually activating a
            // new paid plan silently expire an existing active subscription
            // that runs further into the future.
            $wouldShortenExisting = $user->subscriptions()
                ->where('status', 'active')
                ->where('end_date', '>', $endDate)
                ->exists();

            if ($wouldShortenExisting) {
                throw new \Exception('Store already has an active subscription that extends beyond this billing cycle. Activating this plan would shorten their remaining paid time; extend or cancel it first.');
            }

            $user->subscriptions()->where('status', 'active')->update(['status' => 'expired']);

            $subscription = Subscription::create([
                'user_id' => $user->id,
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
                'currency' => 'NGN',
                'status' => 'success',
                'metadata' => [
                    'plan_name' => ucfirst($plan),
                    'billing_cycle' => $billingCycle,
                    'recorded_by' => Auth::id(),
                    'store_id' => $store->id,
                ],
            ]);

            if ($awardReferralReward) {
                app(ReferralRewardService::class)->award($user, $subscription, (float) $amount, ucfirst($plan));
            }

            ActivityLog::create([
                'user_id' => Auth::id(),
                'action' => 'ACTIVATE_PAID_PLAN',
                'description' => "Activated {$plan} plan ({$billingCycle}) for {$store->name} ({$store->id}) via bank transfer".($reference ? ", ref {$reference}" : ''),
            ]);

            Notification::create([
                'user_id' => $user->id,
                'title' => 'Subscription Activated',
                'message' => 'Your '.ucfirst($plan)." plan has been activated, valid until {$endDate->format('d/m/Y')}.",
                'type' => 'success',
                'is_read' => false,
            ]);

            return true;
        });
    }

    public function impersonateStore($id)
    {
        $store = Store::findOrFail($id);
        $user = $store->user;

        if (! $user) {
            throw new \Exception('Store owner not found.');
        }

        $token = $user->createToken('Impersonation Token', ['*'], TokenLifetime::admin())->plainTextToken;

        ActivityLog::create([
            'user_id' => Auth::id(),
            'action' => 'ADMIN_IMPERSONATION',
            'description' => "Admin impersonating store owner: {$user->email} ({$store->name})",
        ]);

        return [
            'token' => $token,
            'user' => [
                'id' => $user->id,
                'name' => $user->first_name.' '.$user->last_name,
                'email' => $user->email,
                'role' => $user->role,
                'store' => $store->name,
            ],
        ];
    }
}
