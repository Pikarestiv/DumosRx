<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Concerns\ManagesAdminSessionCookie;
use App\Models\User;
use App\Services\Admin\AdminFleetMetricsService;
use App\Services\Admin\AdminPlanScheduleService;
use App\Services\Admin\AdminStoreDetailService;
use App\Services\Admin\AdminStoreReferrerService;
use App\Services\Admin\AdminStoreService;
use App\Services\Admin\Filters\StoreListFilters;
use App\Services\Admin\ManualPlanActivation;
use App\Support\FullAccessToken;
use App\Support\TokenLifetime;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use OpenApi\Attributes as OA;

class AdminStoreController extends AdminBaseController
{
    use ManagesAdminSessionCookie;

    protected $adminStoreService;

    protected $fleetMetrics;

    protected $adminStoreReferrerService;

    public function __construct(
        AdminStoreService $adminStoreService,
        AdminFleetMetricsService $fleetMetrics,
        AdminStoreReferrerService $adminStoreReferrerService,
    ) {
        $this->adminStoreService = $adminStoreService;
        $this->fleetMetrics = $fleetMetrics;
        $this->adminStoreReferrerService = $adminStoreReferrerService;
    }

    #[OA\Get(
        path: '/admin/stores',
        summary: 'List/search stores platform-wide',
        tags: ['Admin'],
        security: [['sanctum' => []]],
        parameters: [
            new OA\Parameter(name: 'page', in: 'query', schema: new OA\Schema(type: 'integer', default: 1)),
            new OA\Parameter(name: 'search', in: 'query', schema: new OA\Schema(type: 'string')),
            new OA\Parameter(name: 'status', in: 'query', schema: new OA\Schema(type: 'string')),
            new OA\Parameter(name: 'plan', in: 'query', schema: new OA\Schema(type: 'string')),
            new OA\Parameter(name: 'archived', in: 'query', description: 'active (default), only, or all', schema: new OA\Schema(type: 'string', enum: ['active', 'only', 'all'])),
            new OA\Parameter(name: 'demo', in: 'query', description: 'all (default), only, or exclude', schema: new OA\Schema(type: 'string', enum: ['all', 'only', 'exclude'])),
            new OA\Parameter(name: 'sort', in: 'query', description: 'name, created_at, status, total_revenue, or needs_you (fixed order: needs-you rank, then 30-day sale count, then id; direction ignored). Anything else keeps the default newest-first ordering.', schema: new OA\Schema(type: 'string', enum: ['name', 'created_at', 'status', 'total_revenue', 'needs_you'])),
            new OA\Parameter(name: 'direction', in: 'query', description: 'asc or desc (default)', schema: new OA\Schema(type: 'string', enum: ['asc', 'desc'])),
            new OA\Parameter(name: 'tab', in: 'query', description: 'Overrides archived/demo when given', schema: new OA\Schema(type: 'string', enum: ['all', 'need_you', 'trial', 'test', 'archived'])),
            new OA\Parameter(name: 'operating_status', in: 'query', schema: new OA\Schema(type: 'string', enum: ['sync_failing', 'offline', 'setting_up', 'quiet', 'selling', 'suspended'])),
            new OA\Parameter(name: 'manager', in: 'query', description: 'A platform user id, or none', schema: new OA\Schema(type: 'string')),
        ],
        responses: [
            new OA\Response(response: 200, description: 'Stores', content: new OA\JsonContent(type: 'object')),
            new OA\Response(response: 403, ref: '#/components/responses/Forbidden', description: 'Missing the view_platform_data permission'),
            new OA\Response(response: 500, ref: '#/components/responses/ServerError'),
        ],
    )]
    public function stores(Request $request)
    {
        return $this->withErrorResponse('Stores', 'Failed to fetch stores', function () use ($request) {
            $includeRevenue = (bool) $request->user()?->hasRole('super_admin');
            $payload = $this->adminStoreService->getStores(
                StoreListFilters::fromRequest($request, $includeRevenue),
            );

            if ($includeRevenue) {
                $payload['stock_value_by_currency'] = $this->fleetMetrics->stockValueByCurrency();
            }

            return response()->json($payload);
        });
    }

    #[OA\Get(
        path: '/admin/stores/registered-by-me',
        summary: 'List only the stores the caller personally registered',
        description: "Scoped alternative to GET /admin/stores (gated on permission:view_platform_data, which platform_admin/agent can also hold) for platform_admin/agent: the stores whose owner carries the caller's id in users.registered_by_id. Carries no revenue figures.",
        tags: ['Admin'],
        security: [['sanctum' => []]],
        parameters: [
            new OA\Parameter(name: 'page', in: 'query', schema: new OA\Schema(type: 'integer', default: 1)),
            new OA\Parameter(name: 'search', in: 'query', schema: new OA\Schema(type: 'string')),
        ],
        responses: [
            new OA\Response(response: 200, description: 'Stores registered by the caller', content: new OA\JsonContent(type: 'object')),
            new OA\Response(response: 403, ref: '#/components/responses/Forbidden', description: 'Caller lacks create_accounts permission'),
            new OA\Response(response: 500, ref: '#/components/responses/ServerError'),
        ],
    )]
    public function storesRegisteredByMe(Request $request)
    {
        return $this->withErrorResponse('My Stores', 'Failed to fetch your registered stores', function () use ($request) {
            return response()->json($this->adminStoreService->getStoresRegisteredBy(
                $request->user()->id,
                $request->query('page', 1),
                $request->query('search'),
            ));
        });
    }

    #[OA\Post(
        path: '/admin/stores',
        summary: 'Register a new store + owner on behalf of a customer',
        tags: ['Admin'],
        security: [['sanctum' => []]],
        requestBody: new OA\RequestBody(required: true, content: new OA\JsonContent(
            required: ['store_name', 'first_name', 'last_name', 'email', 'username', 'phone', 'password'],
            properties: [
                new OA\Property(property: 'store_name', type: 'string', minLength: 2),
                new OA\Property(property: 'first_name', type: 'string', minLength: 2),
                new OA\Property(property: 'last_name', type: 'string', minLength: 2),
                new OA\Property(property: 'email', type: 'string', format: 'email'),
                new OA\Property(property: 'username', type: 'string', minLength: 3, description: 'Local terminal login username, same field the self-serve register flow collects.'),
                new OA\Property(property: 'phone', type: 'string', minLength: 10),
                new OA\Property(property: 'password', type: 'string', format: 'password', minLength: 8),
            ],
        )),
        responses: [
            new OA\Response(response: 201, description: 'Created', content: new OA\JsonContent(type: 'object')),
            new OA\Response(response: 403, ref: '#/components/responses/Forbidden', description: 'Caller lacks create_accounts permission'),
            new OA\Response(response: 422, ref: '#/components/responses/ValidationError'),
            new OA\Response(response: 500, ref: '#/components/responses/ServerError'),
        ],
    )]
    public function registerStore(Request $request)
    {
        if (! $request->user()->hasRole('super_admin') && ! $request->user()->hasPermission('create_accounts')) {
            return response()->json(['error' => 'Unauthorized'], 403);
        }

        $validated = $request->validate([
            'store_name' => 'required|string|min:2',
            'first_name' => 'required|string|min:2',
            'last_name' => 'required|string|min:2',
            'email' => 'required|email|unique:users,email',
            'username' => 'required|string|max:255|unique:users,username',
            'phone' => 'required|string|min:10',
            'password' => 'required|string|min:8',
            'pin' => 'nullable|string|size:4',
            'is_demo' => 'nullable|boolean',
        ]);

        return $this->withErrorResponse('Register Store', 'Failed to register store', function () use ($request, $validated) {
            $store = $this->adminStoreService->registerStore($validated, $request->user()->id);

            return response()->json([
                'message' => 'Store registered successfully',
                'store' => $store,
            ], 201);
        });
    }

    #[OA\Get(
        path: '/admin/stores/{id}',
        summary: 'Full detail payload for one store (Store Details page)',
        description: "Profile, owner, current subscription, account manager, sync health, storefront and Paystack configuration, entity counts, recent transactions and recent activity. The store's staff list is NOT here — it comes from GET /admin/users?account_type=staff&store_id={id}.",
        tags: ['Admin'],
        security: [['sanctum' => []]],
        parameters: [new OA\Parameter(name: 'id', in: 'path', required: true, schema: new OA\Schema(type: 'string'))],
        responses: [
            new OA\Response(response: 200, description: 'Store detail', content: new OA\JsonContent(type: 'object')),
            new OA\Response(response: 403, ref: '#/components/responses/Forbidden', description: 'Missing the view_platform_data permission'),
            new OA\Response(response: 404, description: 'Store not found'),
        ],
    )]
    public function storeDetail(Request $request, AdminStoreDetailService $detailService, string $id)
    {
        return $this->withErrorResponse('Store Detail', 'Failed to fetch store detail', function () use ($request, $detailService, $id) {
            $includeRevenue = (bool) $request->user()?->hasRole('super_admin');
            $data = $detailService->getStoreDetail(
                $id,
                $includeRevenue,
                (bool) $request->user()?->hasPermission('view_platform_health'),
                (bool) $request->user()?->hasPermission('view_platform_revenue'),
            );
            if ($data === null) {
                return response()->json(['error' => 'Store not found'], 404);
            }

            return response()->json($data);
        });
    }

    #[OA\Get(
        path: '/admin/stores/{id}/billing-history',
        summary: "Admin-scoped billing/payment-transaction history for an arbitrary store's owner",
        tags: ['Admin'],
        security: [['sanctum' => []]],
        parameters: [
            new OA\Parameter(name: 'id', in: 'path', required: true, schema: new OA\Schema(type: 'string')),
        ],
        responses: [
            new OA\Response(response: 200, description: 'store_id, store_name, transactions: the /subscription/billing-history row shape (including the ISO-8601 UTC created_at and rebate), with amount in the payment currency plus billing_cycle, payment_method and period_end', content: new OA\JsonContent(type: 'object')),
            new OA\Response(response: 403, ref: '#/components/responses/Forbidden', description: 'Non-super_admin'),
            new OA\Response(response: 404, description: 'Store not found'),
        ],
    )]
    public function billingHistory(Request $request, string $id)
    {
        return $this->withErrorResponse('Billing History', 'Failed to fetch billing history', function () use ($id) {
            $data = $this->adminStoreService->getBillingHistoryForStore($id);
            if ($data === null) {
                return response()->json(['error' => 'Store not found'], 404);
            }

            return response()->json($data);
        });
    }

    #[OA\Post(
        path: '/admin/stores/{id}/suspend',
        summary: 'Suspend a store',
        tags: ['Admin'],
        security: [['sanctum' => []]],
        parameters: [new OA\Parameter(name: 'id', in: 'path', required: true, schema: new OA\Schema(type: 'string'))],
        requestBody: new OA\RequestBody(content: new OA\JsonContent(properties: [
            new OA\Property(property: 'reason', type: 'string', maxLength: 1000, nullable: true),
        ])),
        responses: [
            new OA\Response(response: 200, description: 'Suspended', content: new OA\JsonContent(ref: '#/components/schemas/MessageOnly')),
            new OA\Response(response: 403, ref: '#/components/responses/Forbidden', description: 'Missing the manage_account_status permission'),
            new OA\Response(response: 500, ref: '#/components/responses/ServerError'),
        ],
    )]
    public function suspendStore(Request $request, $id)
    {
        $validated = $request->validate([
            'reason' => 'nullable|string|max:1000',
        ]);

        return $this->withErrorResponse('Suspend', 'Failed to suspend store', function () use ($id, $validated) {
            $this->adminStoreService->suspendStore($id, $validated['reason'] ?? null);

            return response()->json(['message' => 'Store suspended successfully']);
        });
    }

    #[OA\Post(
        path: '/admin/stores/{id}/unsuspend',
        summary: 'Re-activate a suspended store',
        tags: ['Admin'],
        security: [['sanctum' => []]],
        parameters: [new OA\Parameter(name: 'id', in: 'path', required: true, schema: new OA\Schema(type: 'string'))],
        responses: [
            new OA\Response(response: 200, description: 'Re-activated', content: new OA\JsonContent(ref: '#/components/schemas/MessageOnly')),
            new OA\Response(response: 403, ref: '#/components/responses/Forbidden', description: 'Missing the manage_account_status permission'),
            new OA\Response(response: 500, ref: '#/components/responses/ServerError'),
        ],
    )]
    public function unsuspendStore(Request $request, $id)
    {
        return $this->withErrorResponse('Unsuspend', 'Failed to unsuspend store', function () use ($id) {
            $this->adminStoreService->unsuspendStore($id);

            return response()->json(['message' => 'Store re-activated successfully']);
        });
    }

    #[OA\Post(
        path: '/admin/stores/{id}/mark-demo',
        summary: 'Flag a store as a demo account',
        tags: ['Admin'],
        security: [['sanctum' => []]],
        parameters: [new OA\Parameter(name: 'id', in: 'path', required: true, schema: new OA\Schema(type: 'string'))],
        responses: [
            new OA\Response(response: 200, description: 'Marked', content: new OA\JsonContent(ref: '#/components/schemas/MessageOnly')),
            new OA\Response(response: 403, ref: '#/components/responses/Forbidden', description: 'Non-super_admin'),
            new OA\Response(response: 500, ref: '#/components/responses/ServerError'),
        ],
    )]
    public function markStoreDemo(Request $request, $id)
    {
        return $this->withErrorResponse('Mark Demo', 'Failed to mark store as demo', function () use ($id) {
            $this->adminStoreService->markStoreDemo($id);

            return response()->json(['message' => 'Store marked as demo']);
        });
    }

    #[OA\Post(
        path: '/admin/stores/{id}/unmark-demo',
        summary: 'Remove the demo flag from a store',
        tags: ['Admin'],
        security: [['sanctum' => []]],
        parameters: [new OA\Parameter(name: 'id', in: 'path', required: true, schema: new OA\Schema(type: 'string'))],
        responses: [
            new OA\Response(response: 200, description: 'Unmarked', content: new OA\JsonContent(ref: '#/components/schemas/MessageOnly')),
            new OA\Response(response: 403, ref: '#/components/responses/Forbidden', description: 'Non-super_admin'),
            new OA\Response(response: 500, ref: '#/components/responses/ServerError'),
        ],
    )]
    public function unmarkStoreDemo(Request $request, $id)
    {
        return $this->withErrorResponse('Unmark Demo', 'Failed to remove demo flag', function () use ($id) {
            $this->adminStoreService->unmarkStoreDemo($id);

            return response()->json(['message' => 'Demo flag removed']);
        });
    }

    #[OA\Post(
        path: '/admin/stores/{id}/grant-trial',
        summary: 'Grant a store a trial subscription',
        description: 'Pass either `duration` (a preset like "14 days", "1 month", "1 year") or an explicit `end_date`; exactly one is required. `end_date` always wins if both are somehow present.',
        tags: ['Admin'],
        security: [['sanctum' => []]],
        parameters: [new OA\Parameter(name: 'id', in: 'path', description: 'Store ID', required: true, schema: new OA\Schema(type: 'string'))],
        requestBody: new OA\RequestBody(required: true, content: new OA\JsonContent(
            required: ['plan'],
            properties: [
                new OA\Property(property: 'plan', type: 'string', enum: ['starter', 'pro', 'enterprise']),
                new OA\Property(property: 'duration', type: 'string', nullable: true, example: '14 days', description: 'One of: 1 day, 3 days, 7 days, 14 days, 21 days, 30 days, 1 month, 3 months, 6 months, 1 year'),
                new OA\Property(property: 'end_date', type: 'string', format: 'date', nullable: true, description: 'Must be after today. Use instead of `duration` for an exact expiry date.'),
            ],
        )),
        responses: [
            new OA\Response(response: 200, description: 'Granted', content: new OA\JsonContent(ref: '#/components/schemas/MessageOnly')),
            new OA\Response(response: 403, ref: '#/components/responses/Forbidden', description: 'Non-super_admin'),
            new OA\Response(response: 422, ref: '#/components/responses/ValidationError'),
            new OA\Response(response: 500, ref: '#/components/responses/ServerError'),
        ],
    )]
    public function grantTrial(Request $request, $id)
    {
        if (! $request->user()->hasRole('super_admin') && ! $request->user()->hasPermission('grant_trials')) {
            return response()->json(['error' => 'Unauthorized'], 403);
        }

        $validated = $request->validate([
            'plan' => 'required|string|in:starter,pro,enterprise',
            'duration' => 'required_without:end_date|nullable|string',
            'end_date' => 'required_without:duration|nullable|date|after:today',
        ]);

        return $this->withErrorResponse('Grant Trial', 'Failed to grant trial', function () use ($id, $validated) {
            $this->adminStoreService->grantTrial($id, $validated['plan'], $validated['duration'] ?? null, $validated['end_date'] ?? null);

            return response()->json(['message' => 'Trial granted successfully']);
        }, withReason: true);
    }

    #[OA\Post(
        path: '/admin/stores/{id}/activate-plan',
        summary: 'Manually activate a paid subscription for a store (e.g. after a bank transfer)',
        description: 'For payments settled outside the automated checkout flow. Creates a non-trial active Subscription running from now to the later of now and the current paid-to date plus the cycle (paid days carry over, also when the plan changes), expires the previous active rows, and records a PaymentTransaction (provider=bank_transfer) so it appears in billing history and platform revenue reporting.',
        tags: ['Admin'],
        security: [['sanctum' => []]],
        parameters: [new OA\Parameter(name: 'id', in: 'path', description: 'Store ID', required: true, schema: new OA\Schema(type: 'string'))],
        requestBody: new OA\RequestBody(required: true, content: new OA\JsonContent(
            required: ['plan', 'billing_cycle', 'amount'],
            properties: [
                new OA\Property(property: 'plan', type: 'string', enum: ['starter', 'pro', 'enterprise']),
                new OA\Property(property: 'billing_cycle', type: 'string', enum: ['monthly', 'yearly']),
                new OA\Property(property: 'amount', type: 'number', description: "Amount paid, more than 0, recorded in the store's currency"),
                new OA\Property(property: 'reference', type: 'string', nullable: true, description: 'Bank reference/note for the transfer'),
                new OA\Property(property: 'award_referral_reward', type: 'boolean', nullable: true, description: "super_admin only. Award the owner's referrer the standard referral reward on `amount` (see ReferralRewardService). Defaults to false."),
                new OA\Property(property: 'start', type: 'string', enum: ['now', 'after_current'], nullable: true, description: '`now` (default) replaces the current subscription immediately. `after_current` queues the plan to start when the current subscription (trial or paid) ends, keeping its remaining time. 422 when there is no current subscription, or a plan is already queued.'),
                new OA\Property(property: 'rebate_amount', type: 'number', nullable: true, description: 'Rebate/discount given on top of the cash in `amount`, in naira. Stored on the payment only: revenue and the referral reward stay on `amount`. 0 or omitted means no rebate.'),
                new OA\Property(property: 'rebate_reason', type: 'string', maxLength: 120, nullable: true, description: 'Required when rebate_amount > 0; 422 when sent without a positive rebate_amount.'),
                new OA\Property(property: 'payment_method', type: 'string', nullable: true, enum: ['transfer', 'cash', 'card_pos', 'mobile_money', 'other'], description: 'How they paid, stored in the payment metadata. Omitted by older admin bundles.'),
            ],
        )),
        responses: [
            new OA\Response(response: 200, description: 'Activated', content: new OA\JsonContent(ref: '#/components/schemas/MessageOnly')),
            new OA\Response(response: 403, ref: '#/components/responses/Forbidden', description: 'Non-super_admin'),
            new OA\Response(response: 422, ref: '#/components/responses/ValidationError'),
            new OA\Response(response: 500, ref: '#/components/responses/ServerError'),
        ],
    )]
    public function activatePlan(Request $request, $id)
    {
        if (! $request->user()->hasRole('super_admin') && ! $request->user()->hasPermission('grant_trials')) {
            return response()->json(['error' => 'Unauthorized'], 403);
        }

        $validated = $request->validate([
            'plan' => 'required|string|in:starter,pro,enterprise',
            'billing_cycle' => 'required|string|in:monthly,yearly',
            'amount' => 'required|numeric|gt:0|max:9999999999.99',
            'reference' => 'nullable|string|max:255',
            'award_referral_reward' => 'sometimes|boolean',
            'start' => 'sometimes|nullable|string|in:now,after_current',
            ...AdminPlanScheduleService::REBATE_RULES,
            'payment_method' => 'nullable|string|in:'.implode(',', array_keys(ManualPlanActivation::PAYMENT_METHODS)),
        ]);
        $rebate = app(AdminPlanScheduleService::class)->normalizeRebate($validated);

        $awardReferralReward = $request->boolean('award_referral_reward');
        if ($awardReferralReward && ! $request->user()->hasRole('super_admin')) {
            return response()->json(['error' => 'Only a super admin can award a referral reward.'], 403);
        }

        return $this->withErrorResponse('Activate Plan', 'Failed to activate plan', function () use ($id, $validated, $awardReferralReward, $rebate) {
            $this->adminStoreService->activatePaidPlan($id, $validated['plan'], $validated['billing_cycle'], $validated['amount'], $validated['reference'] ?? null, $awardReferralReward, $validated['payment_method'] ?? null, $validated['start'] ?? 'now', $rebate);

            return response()->json(['message' => 'Plan activated successfully']);
        }, withReason: true);
    }

    #[OA\Put(
        path: '/admin/stores/{id}/account-manager',
        summary: "Reassign a store account's contact specialist / account manager",
        description: 'Separate from registered_by_id (referral attribution) - see User::accountManager(). Pass account_manager_id: null to clear the explicit assignment and fall back to registered_by_id / the platform default.',
        tags: ['Admin'],
        security: [['sanctum' => []]],
        parameters: [new OA\Parameter(name: 'id', in: 'path', required: true, schema: new OA\Schema(type: 'string'))],
        requestBody: new OA\RequestBody(required: true, content: new OA\JsonContent(
            properties: [new OA\Property(property: 'account_manager_id', type: 'string', format: 'uuid', nullable: true)],
        )),
        responses: [
            new OA\Response(response: 200, description: 'Reassigned', content: new OA\JsonContent(ref: '#/components/schemas/MessageOnly')),
            new OA\Response(response: 403, ref: '#/components/responses/Forbidden', description: 'Non-super_admin'),
            new OA\Response(response: 422, ref: '#/components/responses/ValidationError'),
        ],
    )]
    #[OA\Get(
        path: '/admin/account-managers',
        summary: 'List platform staff eligible to be a contact specialist / account manager',
        tags: ['Admin'],
        security: [['sanctum' => []]],
        responses: [
            new OA\Response(response: 200, description: 'List', content: new OA\JsonContent(properties: [
                new OA\Property(property: 'data', type: 'array', items: new OA\Items(type: 'object')),
            ])),
            new OA\Response(response: 403, ref: '#/components/responses/Forbidden', description: 'Non-super_admin'),
        ],
    )]
    public function accountManagerCandidates(Request $request)
    {
        return response()->json(['data' => $this->adminStoreService->getAccountManagerCandidates()]);
    }

    public function updateAccountManager(Request $request, $id)
    {
        $validated = $request->validate([
            'account_manager_id' => 'nullable|exists:users,id',
        ]);

        $store = \App\Models\Store::findOrFail($id);
        $owner = $store->user;
        if (! $owner) {
            return response()->json(['error' => 'Store owner not found.'], 404);
        }

        $owner->account_manager_id = $validated['account_manager_id'] ?? null;
        $owner->save();

        return response()->json(['message' => 'Account manager updated successfully']);
    }

    #[OA\Put(
        path: '/admin/stores/{id}/referrer',
        summary: "Reassign who referred a store's owner",
        description: 'Forward-only: sets users.referred_by_id on the store owner and writes an audit entry. Never rewrites existing referral credit or commission rows.',
        tags: ['Admin'],
        security: [['sanctum' => []]],
        parameters: [new OA\Parameter(name: 'id', in: 'path', required: true, schema: new OA\Schema(type: 'string'))],
        requestBody: new OA\RequestBody(required: true, content: new OA\JsonContent(
            properties: [new OA\Property(property: 'referrer_id', type: 'string', nullable: true)],
        )),
        responses: [
            new OA\Response(response: 200, description: 'Reassigned'),
            new OA\Response(response: 403, ref: '#/components/responses/Forbidden', description: 'Non-super_admin'),
            new OA\Response(response: 422, description: 'Unknown referrer, or a self-referral'),
            new OA\Response(response: 500, ref: '#/components/responses/ServerError'),
        ],
    )]
    public function updateReferrer(Request $request, $id)
    {
        $validated = $request->validate([
            'referrer_id' => ['present', 'nullable', 'string'],
        ]);

        return $this->withErrorResponse('Update Referrer', 'Failed to reassign the referrer', function () use ($id, $validated) {
            $referrer = $this->adminStoreReferrerService->updateReferrer($id, $validated['referrer_id']);

            return response()->json([
                'message' => 'Referrer reassigned.',
                'referrer' => $referrer,
            ]);
        });
    }

    #[OA\Post(
        path: '/admin/stores/{id}/impersonate',
        summary: "Start impersonating a store's owner session",
        description: "Returns the impersonated user's token in the JSON body; the admin panel passes it straight to /admin/handoff's createHandoffCode() for cross-origin transfer to app.dumosrx.com (see AuthHandoffController) — it never uses a cookie.",
        tags: ['Admin'],
        security: [['sanctum' => []]],
        parameters: [new OA\Parameter(name: 'id', in: 'path', description: 'Store ID', required: true, schema: new OA\Schema(type: 'string'))],
        responses: [
            new OA\Response(response: 200, description: 'Impersonation session started', content: new OA\JsonContent(type: 'object')),
            new OA\Response(response: 403, ref: '#/components/responses/Forbidden', description: 'Missing the impersonate_store permission'),
            new OA\Response(response: 500, ref: '#/components/responses/ServerError'),
        ],
    )]
    public function impersonateStore(Request $request, $id)
    {
        try {
            $data = $this->adminStoreService->impersonateStore($id);

            return response()->json($data);
        } catch (\Exception $e) {
            Log::error('Admin Impersonate Error: '.$e->getMessage());

            return response()->json(['error' => 'Impersonation failed: '.$e->getMessage()], 500);
        }
    }

    #[OA\Post(
        path: '/admin/restore-session',
        summary: "End impersonation and restore the admin's own session",
        description: 'Dead code from the current UI\'s perspective (useRestoreSessionMutation is defined but never called — impersonation return uses the handoff-code flow instead) — kept working and hardened rather than removed, in case it is wired up later. The supplied token must resolve to a live, full-ability (`*`), unexpired Sanctum token owned by a super_admin; it is not trusted blindly.',
        tags: ['Admin'],
        security: [['sanctum' => []]],
        requestBody: new OA\RequestBody(required: true, content: new OA\JsonContent(
            required: ['token'],
            properties: [new OA\Property(property: 'token', type: 'string', description: "The admin's own token to restore")],
        )),
        responses: [
            new OA\Response(response: 200, description: 'Restored', content: new OA\JsonContent(ref: '#/components/schemas/MessageOnly')),
            new OA\Response(response: 401, ref: '#/components/responses/Unauthorized'),
            new OA\Response(response: 403, description: 'Token does not belong to a super_admin', content: new OA\JsonContent(ref: '#/components/schemas/MessageOnly')),
            new OA\Response(response: 422, ref: '#/components/responses/ValidationError'),
        ],
    )]
    public function restoreSession(Request $request)
    {
        $validated = $request->validate([
            'token' => 'required|string',
        ]);

        $admin = FullAccessToken::find($validated['token'])?->tokenable;

        if (! $admin instanceof User || ! $admin->hasRole('super_admin')) {
            return response()->json(['error' => 'Invalid restore token.'], 403);
        }

        $this->adminStoreService->endImpersonation($admin);

        $refreshToken = $admin->createToken('admin-refresh', ['refresh'], TokenLifetime::admin())->plainTextToken;

        return response()->json(['message' => 'Session restored'])
            ->withCookie($this->buildAdminSessionCookie($request, $refreshToken));
    }
}
