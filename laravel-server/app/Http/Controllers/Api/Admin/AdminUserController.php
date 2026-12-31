<?php

namespace App\Http\Controllers\Api\Admin;

use App\Exceptions\StoreActionBlockedException;
use App\Services\Admin\AdminPlanScheduleService;
use App\Services\Admin\AdminUserDeviceService;
use App\Services\Admin\AdminUserService;
use App\Services\Admin\Filters\UserListFilters;
use App\Services\Admin\ManualPlanActivation;
use App\Services\Admin\Users\PlatformInviteSender;
use App\Services\Admin\Users\UserListQuery;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use OpenApi\Attributes as OA;

class AdminUserController extends AdminBaseController
{
    protected $adminUserService;

    public function __construct(
        AdminUserService $adminUserService,
        private AdminUserDeviceService $adminUserDeviceService,
    ) {
        $this->adminUserService = $adminUserService;
    }

    #[OA\Get(
        path: '/admin/users',
        summary: 'List/search users platform-wide',
        tags: ['Admin'],
        security: [['sanctum' => []]],
        parameters: [
            new OA\Parameter(name: 'page', in: 'query', schema: new OA\Schema(type: 'integer', default: 1)),
            new OA\Parameter(name: 'search', in: 'query', description: 'First or last name, email, id, store name (owned, unarchived), or phone digits with or without the country code or leading 0 (7+ digits)', schema: new OA\Schema(type: 'string')),
            new OA\Parameter(name: 'per_page', in: 'query', description: 'Rows per page, default 10 (older admin bundles), capped at 50', schema: new OA\Schema(type: 'integer', default: 10, maximum: 50)),
            new OA\Parameter(name: 'signed_in', in: 'query', description: 'never = no last_login_at; stale_30d = last signed in more than 30 days ago (never-signed-in rows excluded)', schema: new OA\Schema(type: 'string', enum: ['never', 'stale_30d'])),
            new OA\Parameter(name: 'role', in: 'query', description: 'Filter by exact role slug (e.g. super_admin, store_owner, specialist, sales_staff)', schema: new OA\Schema(type: 'string')),
            new OA\Parameter(name: 'account_type', in: 'query', description: 'owners = accounts owning an unarchived store (stores.user_id), staff = accounts working at one (users.store_id), platform = neither and holding a platform role (an owner whose only store is archived is in neither, A-571). Omit for every account.', schema: new OA\Schema(type: 'string', enum: ['owners', 'staff', 'platform'])),
            new OA\Parameter(name: 'store_id', in: 'query', description: "Restrict to accounts affiliated with this store, as its owner or its staff. Combine with account_type=staff for a store's team.", schema: new OA\Schema(type: 'string')),
            new OA\Parameter(name: 'sort', in: 'query', description: 'name, email, created_at, last_login_at or role. Anything else keeps the default newest-first ordering.', schema: new OA\Schema(type: 'string', enum: ['name', 'email', 'created_at', 'last_login_at', 'role'])),
            new OA\Parameter(name: 'direction', in: 'query', description: 'asc or desc (default)', schema: new OA\Schema(type: 'string', enum: ['asc', 'desc'])),
        ],
        responses: [
            new OA\Response(response: 200, description: 'Users', content: new OA\JsonContent(type: 'object')),
            new OA\Response(response: 403, ref: '#/components/responses/Forbidden', description: 'Missing the view_platform_data permission'),
            new OA\Response(response: 422, description: 'Unrecognized account_type'),
            new OA\Response(response: 500, ref: '#/components/responses/ServerError'),
        ],
    )]
    public function users(Request $request)
    {
        $validated = $request->validate(UserListFilters::rules());

        return $this->withErrorResponse('Users', 'Failed to fetch users', function () use ($request, $validated) {
            return response()->json($this->adminUserService->getGlobalUsers(
                UserListFilters::fromRequest($request, $validated),
            ));
        });
    }

    #[OA\Get(
        path: '/admin/users/{id}/permissions',
        summary: "One user's effective permissions",
        description: 'Single-user lookup, not folded into GET /admin/users: appending this to every row of a paginated list reintroduced the N+1 that b7a39eea removed (each slug check can run 1-3 queries). Backs the per-admin permission-override form, which needs one user\'s current state, not the whole page\'s.',
        tags: ['Admin'],
        security: [['sanctum' => []]],
        responses: [
            new OA\Response(response: 200, description: 'effective_permissions for this user', content: new OA\JsonContent(type: 'object')),
            new OA\Response(response: 403, ref: '#/components/responses/Forbidden', description: 'Missing the view_platform_data permission'),
            new OA\Response(response: 404, description: 'No such user'),
            new OA\Response(response: 500, ref: '#/components/responses/ServerError'),
        ],
    )]
    public function effectivePermissions(string $id)
    {
        return $this->withErrorResponse('User Permissions', 'Failed to fetch permissions', function () use ($id) {
            return response()->json([
                'effective_permissions' => $this->adminUserService->getEffectivePermissions($id),
            ]);
        });
    }

    #[OA\Get(
        path: '/admin/users/{id}/devices',
        summary: 'Every device this user has ever synced from, most recent first',
        description: "Backs the Store Staff list's \"view sync history\" drill-down. Not folded into GET /admin/users for the same N+1 reason as effectivePermissions() above: that list already shows the single most recent device per row.",
        tags: ['Admin'],
        security: [['sanctum' => []]],
        responses: [
            new OA\Response(response: 200, description: 'Device rows for this user', content: new OA\JsonContent(properties: [
                new OA\Property(property: 'devices', type: 'array', items: new OA\Items(type: 'object')),
            ])),
            new OA\Response(response: 403, ref: '#/components/responses/Forbidden', description: 'Missing the view_platform_data permission'),
            new OA\Response(response: 500, ref: '#/components/responses/ServerError'),
        ],
    )]
    public function devices(string $id)
    {
        return $this->withErrorResponse('User Devices', 'Failed to fetch devices', function () use ($id) {
            return response()->json([
                'devices' => $this->adminUserDeviceService->getUserDevices($id),
            ]);
        });
    }

    #[OA\Get(
        path: '/admin/my-referrals',
        summary: "Accounts the caller registered or that signed up via the caller's referral link",
        description: 'Available to super_admin/platform_admin/agent (the manage_platform gate on this whole route group already covers that). Defaults to the caller\'s own attribution; super_admin may pass user_id to view any platform user\'s.',
        tags: ['Admin'],
        security: [['sanctum' => []]],
        parameters: [new OA\Parameter(name: 'user_id', in: 'query', description: 'super_admin only: view another platform user\'s referrals', schema: new OA\Schema(type: 'string'))],
        responses: [
            new OA\Response(response: 200, description: 'Referral code + attributed accounts', content: new OA\JsonContent(type: 'object')),
            new OA\Response(response: 403, description: 'Requested another user\'s referrals without being super_admin'),
        ],
    )]
    public function myReferrals(Request $request)
    {
        $caller = $request->user();
        $targetId = $caller->id;

        if ($request->filled('user_id') && $request->query('user_id') !== $caller->id) {
            if (! $caller->hasRole('super_admin')) {
                return response()->json(['error' => 'Unauthorized'], 403);
            }
            $targetId = $request->query('user_id');
        }

        return $this->withErrorResponse('My Referrals', 'Failed to fetch referrals', function () use ($targetId) {
            return response()->json($this->adminUserService->getReferralsFor($targetId));
        });
    }

    #[OA\Get(
        path: '/admin/referral-code/check',
        summary: 'Check whether a custom platform referral code is available',
        description: 'Available to super_admin/platform_admin/agent. Normalizes the same way updateReferralCode does, so what\'s reported available is exactly what would be saved.',
        tags: ['Admin'],
        security: [['sanctum' => []]],
        parameters: [
            new OA\Parameter(name: 'code', in: 'query', required: true, schema: new OA\Schema(type: 'string')),
            new OA\Parameter(name: 'user_id', in: 'query', description: 'Exclude this user\'s own current code from the collision check (i.e. re-saving your own code as-is)', schema: new OA\Schema(type: 'string')),
        ],
        responses: [
            new OA\Response(response: 200, description: 'Availability + normalized code', content: new OA\JsonContent(properties: [
                new OA\Property(property: 'available', type: 'boolean'),
                new OA\Property(property: 'code', type: 'string'),
            ])),
        ],
    )]
    public function checkReferralCode(Request $request)
    {
        $request->validate(['code' => 'required|string']);

        return response()->json(
            $this->adminUserService->checkReferralCodeAvailable($request->query('code'), $request->query('user_id'))
        );
    }

    #[OA\Post(
        path: '/admin/referral-code',
        summary: 'Set a custom platform referral code',
        description: 'Self-service: defaults to the caller\'s own code. super_admin may pass user_id to set another platform user\'s.',
        tags: ['Admin'],
        security: [['sanctum' => []]],
        requestBody: new OA\RequestBody(required: true, content: new OA\JsonContent(
            required: ['code'],
            properties: [
                new OA\Property(property: 'code', type: 'string', minLength: 3, maxLength: 32),
                new OA\Property(property: 'user_id', type: 'string', nullable: true, description: 'super_admin only'),
            ],
        )),
        responses: [
            new OA\Response(response: 200, description: 'Updated', content: new OA\JsonContent(properties: [
                new OA\Property(property: 'platform_referral_code', type: 'string'),
            ])),
            new OA\Response(response: 403, description: 'Tried to edit another user\'s code without being super_admin'),
            new OA\Response(response: 422, description: 'Invalid format or already taken'),
        ],
    )]
    public function updateReferralCode(Request $request)
    {
        $request->validate(['code' => 'required|string']);
        $caller = $request->user();
        $targetId = $request->filled('user_id') ? $request->input('user_id') : $caller->id;

        try {
            $code = $this->adminUserService->updateReferralCode($targetId, $request->input('code'), $caller->id);

            return response()->json(['platform_referral_code' => $code]);
        } catch (\Exception $e) {
            $status = str_contains($e->getMessage(), 'super_admin') ? 403 : 422;

            return response()->json(['error' => $e->getMessage()], $status);
        }
    }

    #[OA\Post(
        path: '/admin/users/{id}/grant-trial',
        summary: 'Grant a user (rather than a store) a trial subscription',
        description: 'Same semantics as `/admin/stores/{id}/grant-trial`: pass either `duration` or `end_date`.',
        tags: ['Admin'],
        security: [['sanctum' => []]],
        parameters: [new OA\Parameter(name: 'id', in: 'path', description: 'User ID', required: true, schema: new OA\Schema(type: 'string'))],
        requestBody: new OA\RequestBody(required: true, content: new OA\JsonContent(
            required: ['plan'],
            properties: [
                new OA\Property(property: 'plan', type: 'string', enum: ['starter', 'pro', 'enterprise']),
                new OA\Property(property: 'duration', type: 'string', nullable: true, example: '14 days'),
                new OA\Property(property: 'end_date', type: 'string', format: 'date', nullable: true),
            ],
        )),
        responses: [
            new OA\Response(response: 200, description: 'Granted', content: new OA\JsonContent(ref: '#/components/schemas/MessageOnly')),
            new OA\Response(response: 403, ref: '#/components/responses/Forbidden', description: 'Non-super_admin'),
            new OA\Response(response: 422, ref: '#/components/responses/ValidationError'),
            new OA\Response(response: 500, ref: '#/components/responses/ServerError'),
        ],
    )]
    public function grantUserTrial(Request $request, $id)
    {
        if (! $request->user()->hasRole('super_admin') && ! $request->user()->hasPermission('grant_trials')) {
            return response()->json(['error' => 'Unauthorized'], 403);
        }

        $validated = $request->validate([
            'plan' => 'required|string|in:starter,pro,enterprise',
            'duration' => 'required_without:end_date|nullable|string',
            'end_date' => 'required_without:duration|nullable|date|after:today',
        ]);

        return $this->withErrorResponse('Grant User Trial', 'Failed to grant trial', function () use ($id, $validated) {
            $this->adminUserService->grantUserTrial($id, $validated['plan'], $validated['duration'] ?? null, $validated['end_date'] ?? null);

            return response()->json(['message' => 'Trial granted successfully']);
        }, withReason: true);
    }

    #[OA\Post(
        path: '/admin/users/{id}/activate-plan',
        summary: 'Manually activate a paid subscription for a user (e.g. after a bank transfer)',
        description: 'For payments settled outside the automated checkout flow. Creates a non-trial active Subscription running from now to the later of now and the current paid-to date plus the cycle (paid days carry over, also when the plan changes), expires the previous active rows, and records a PaymentTransaction (provider=bank_transfer) so it appears in billing history and platform revenue reporting.',
        tags: ['Admin'],
        security: [['sanctum' => []]],
        parameters: [new OA\Parameter(name: 'id', in: 'path', description: 'User ID', required: true, schema: new OA\Schema(type: 'string'))],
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
    public function activateUserPlan(Request $request, $id)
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

        return $this->withErrorResponse('Activate User Plan', 'Failed to activate plan', function () use ($id, $validated, $awardReferralReward, $rebate) {
            $this->adminUserService->activatePaidPlan($id, $validated['plan'], $validated['billing_cycle'], $validated['amount'], $validated['reference'] ?? null, $awardReferralReward, $validated['payment_method'] ?? null, $validated['start'] ?? 'now', $rebate);

            return response()->json(['message' => 'Plan activated successfully']);
        }, withReason: true);
    }

    #[OA\Post(
        path: '/admin/users',
        summary: 'Create a new platform-level account (super_admin, platform_admin, or agent)',
        description: 'super_admin-only: creating platform-level accounts (including other super_admins) is a privilege-escalation-sensitive action kept exclusive to super_admin, unlike account creation for customers (create_accounts permission, shared with platform_admin/agent).',
        tags: ['Admin'],
        security: [['sanctum' => []]],
        requestBody: new OA\RequestBody(required: true, content: new OA\JsonContent(
            required: ['first_name', 'last_name', 'email'],
            properties: [
                new OA\Property(property: 'first_name', type: 'string', minLength: 2),
                new OA\Property(property: 'last_name', type: 'string', minLength: 2),
                new OA\Property(property: 'email', type: 'string', format: 'email'),
                new OA\Property(property: 'phone', type: 'string', nullable: true),
                new OA\Property(property: 'password', type: 'string', format: 'password', minLength: 8, nullable: true, description: 'Omit to invite: the account gets a random password and is emailed a 60-minute set-password link (reset link with next=admin). Older admin bundles still send one.'),
                new OA\Property(property: 'role', type: 'string', enum: AdminUserService::PLATFORM_ROLES, default: 'platform_admin', description: 'Also accepts any custom platform role slug; OpenAPI enums are static so only the 3 built-ins are listed here.'),
            ],
        )),
        responses: [
            new OA\Response(response: 201, description: 'Created. `invited` is true when a set-password link was sent, false when a password was given or the email could not be sent (the account is kept; use reset-password to resend).', content: new OA\JsonContent(properties: [
                new OA\Property(property: 'message', type: 'string'),
                new OA\Property(property: 'user', type: 'object'),
                new OA\Property(property: 'invited', type: 'boolean'),
            ])),
            new OA\Response(response: 403, ref: '#/components/responses/Forbidden', description: 'Non-super_admin'),
            new OA\Response(response: 422, ref: '#/components/responses/ValidationError'),
            new OA\Response(response: 500, ref: '#/components/responses/ServerError'),
        ],
    )]
    public function createPlatformAdmin(Request $request)
    {
        $validated = $request->validate([
            'first_name' => 'required|string|min:2',
            'last_name' => 'required|string|min:2',
            'email' => 'required|email|unique:users,email',
            'phone' => 'nullable|string',
            'password' => 'nullable|string|min:8',
            'role' => ['nullable', 'string', Rule::in(AdminUserService::platformRoleSlugs())],
        ]);

        return $this->withErrorResponse('Create Platform Admin', 'Failed to create platform account', function () use ($request, $validated) {
            $user = $this->adminUserService->createPlatformAdmin($validated, $request->user()->id);

            return response()->json([
                'message' => 'Platform account created successfully',
                'user' => $user,
                'invited' => isset($validated['password']) ? false : app(PlatformInviteSender::class)->send($user),
            ], 201);
        });
    }

    #[OA\Put(
        path: '/admin/users/{id}',
        summary: "Update a platform user's profile fields",
        description: 'super_admin only, and able to edit other admins. Scoped to first_name/last_name/phone/email/role; password, account status and plan keep their own endpoints and are rejected here. A super_admin cannot change their own role, nor demote the last active super_admin.',
        tags: ['Admin'],
        security: [['sanctum' => []]],
        parameters: [new OA\Parameter(name: 'id', in: 'path', required: true, schema: new OA\Schema(type: 'string'))],
        requestBody: new OA\RequestBody(content: new OA\JsonContent(properties: [
            new OA\Property(property: 'first_name', type: 'string', minLength: 2),
            new OA\Property(property: 'last_name', type: 'string', minLength: 2),
            new OA\Property(property: 'phone', type: 'string', nullable: true),
            new OA\Property(property: 'email', type: 'string', format: 'email'),
            new OA\Property(property: 'role', type: 'string', enum: AdminUserService::PLATFORM_ROLES, description: 'Also accepts any custom platform role slug created via the role-delegation endpoints; OpenAPI enums are static so only the 3 built-ins are listed here.'),
        ])),
        responses: [
            new OA\Response(response: 200, description: 'Updated', content: new OA\JsonContent(type: 'object')),
            new OA\Response(response: 403, ref: '#/components/responses/Forbidden', description: 'Non-super_admin'),
            new OA\Response(response: 422, ref: '#/components/responses/ValidationError'),
            new OA\Response(response: 500, ref: '#/components/responses/ServerError'),
        ],
    )]
    public function updateUser(Request $request, $id)
    {
        $validated = $request->validate([
            'first_name' => 'sometimes|required|string|min:2',
            'last_name' => 'sometimes|required|string|min:2',
            'phone' => 'sometimes|nullable|string',
            'email' => ['sometimes', 'required', 'email', Rule::unique('users', 'email')->ignore($id)],
            'role' => ['sometimes', 'required', 'string', Rule::in(AdminUserService::platformRoleSlugs())],
            'password' => 'prohibited',
            'password_confirmation' => 'prohibited',
            'is_active' => 'prohibited',
            'status' => 'prohibited',
            'plan' => 'prohibited',
            'subscription_tier' => 'prohibited',
            'trial_ends_at' => 'prohibited',
        ]);

        return $this->withErrorResponse('Update User', 'Failed to update user', function () use ($request, $validated, $id) {
            $user = $this->adminUserService->updateUserProfile($id, $validated, $request->user()->id);

            return response()->json([
                'message' => 'User profile updated successfully',
                'user' => $user,
            ]);
        });
    }

    #[OA\Post(
        path: '/admin/users/{id}/deactivate',
        summary: 'Deactivate a user account',
        description: 'Turning off a super admin needs a super admin caller (403 otherwise, checked first) and another active super admin (422 "There must always be at least one super admin.", checked under row locks in the same transaction as the write); both checks sit on the service (Concerns\\GuardsDeactivation). A deactivated account\'s existing tokens are refused at once by CheckAccountStatus, a super admin\'s included (A-572); they are not revoked, so turning the account back on restores them.',
        tags: ['Admin'],
        security: [['sanctum' => []]],
        parameters: [new OA\Parameter(name: 'id', in: 'path', required: true, schema: new OA\Schema(type: 'string'))],
        responses: [
            new OA\Response(response: 200, description: 'Deactivated', content: new OA\JsonContent(ref: '#/components/schemas/MessageOnly')),
            new OA\Response(response: 403, ref: '#/components/responses/Forbidden', description: 'Missing the manage_account_status permission, or the target is a super admin and the caller is not'),
            new OA\Response(response: 422, description: 'Self-deactivation, or the target is the last active super admin', content: new OA\JsonContent(ref: '#/components/schemas/MessageOnly')),
            new OA\Response(response: 500, ref: '#/components/responses/ServerError'),
        ],
    )]
    public function deactivateUser(Request $request, $id)
    {
        if ($id === $request->user()->id) {
            return response()->json([
                'message' => 'You cannot deactivate your own account.',
            ], 422);
        }

        return $this->withErrorResponse('Deactivate User', 'Failed to deactivate user', function () use ($id) {
            try {
                $this->adminUserService->deactivateUser($id);
            } catch (AuthorizationException $e) {
                return response()->json(['message' => $e->getMessage()], 403);
            }

            return response()->json(['message' => 'User deactivated successfully']);
        });
    }

    #[OA\Post(
        path: '/admin/users/{id}/reactivate',
        summary: 'Reactivate a deactivated user account',
        description: 'Turning a super admin back on needs a super admin caller (403 otherwise), the same rule as deactivate.',
        tags: ['Admin'],
        security: [['sanctum' => []]],
        parameters: [new OA\Parameter(name: 'id', in: 'path', required: true, schema: new OA\Schema(type: 'string'))],
        responses: [
            new OA\Response(response: 200, description: 'Reactivated', content: new OA\JsonContent(ref: '#/components/schemas/MessageOnly')),
            new OA\Response(response: 403, ref: '#/components/responses/Forbidden', description: 'Missing the manage_account_status permission, or the target is a super admin and the caller is not'),
            new OA\Response(response: 500, ref: '#/components/responses/ServerError'),
        ],
    )]
    public function reactivateUser(Request $request, $id)
    {
        return $this->withErrorResponse('Reactivate User', 'Failed to reactivate user', function () use ($id) {
            try {
                $this->adminUserService->reactivateUser($id);
            } catch (AuthorizationException $e) {
                return response()->json(['message' => $e->getMessage()], 403);
            }

            return response()->json(['message' => 'User reactivated successfully']);
        });
    }

    #[OA\Delete(
        path: '/admin/users/{id}',
        summary: 'Archive a user account and the stores they own',
        description: 'Deprecated: the Platform users redesign (phase 10) drops the admin control that calls it; kept with its guards unchanged for older admin bundles until ACT-050. Soft-deletes the user and any stores they own; the email becomes reusable, there is no restore endpoint.',
        deprecated: true,
        tags: ['Admin'],
        security: [['sanctum' => []]],
        parameters: [new OA\Parameter(name: 'id', in: 'path', required: true, schema: new OA\Schema(type: 'string'))],
        responses: [
            new OA\Response(response: 200, description: 'Deleted', content: new OA\JsonContent(ref: '#/components/schemas/MessageOnly')),
            new OA\Response(response: 403, ref: '#/components/responses/Forbidden', description: 'Non-super_admin'),
            new OA\Response(response: 422, ref: '#/components/responses/ValidationError', description: 'Refused: target is the acting admin or a platform account'),
            new OA\Response(response: 500, ref: '#/components/responses/ServerError'),
        ],
    )]
    public function deleteUser(Request $request, $id)
    {
        return $this->withErrorResponse('Delete User', 'Failed to delete user', function () use ($id) {
            try {
                $this->adminUserService->deleteUser($id);
            } catch (StoreActionBlockedException $e) {
                return response()->json(['error' => $e->getMessage()], 422);
            }

            return response()->json(['message' => 'User account and the stores they own have been archived']);
        });
    }

    #[OA\Post(
        path: '/admin/users/{id}/reset-password',
        summary: 'Email a user a link to choose a new password',
        description: 'Reuses the forgot-password reset token (60 minutes). The current password keeps working until the link is used. temp_password is always null and kept only for older admin bundles. store_id (optional, one of the target\'s stores) is the store the audit row lands on; without it, the oldest owned store.',
        tags: ['Admin'],
        security: [['sanctum' => []]],
        parameters: [new OA\Parameter(name: 'id', in: 'path', required: true, schema: new OA\Schema(type: 'string'))],
        requestBody: new OA\RequestBody(required: false, content: new OA\JsonContent(properties: [new OA\Property(property: 'store_id', type: 'string', nullable: true)])),
        responses: [
            new OA\Response(response: 200, description: 'Reset', content: new OA\JsonContent(properties: [
                new OA\Property(property: 'message', type: 'string'),
                new OA\Property(property: 'email', type: 'string', format: 'email'),
                new OA\Property(property: 'temp_password', type: 'string', nullable: true),
            ])),
            new OA\Response(response: 403, ref: '#/components/responses/Forbidden', description: 'Missing the reset_user_passwords permission'),
            new OA\Response(response: 422, description: 'The user has no email address, or store_id is not one of their stores', content: new OA\JsonContent(ref: '#/components/schemas/MessageOnly')),
            new OA\Response(response: 429, description: 'Rate limited: 5 per minute per admin (throttle:admin-password-reset)'),
            new OA\Response(response: 500, ref: '#/components/responses/ServerError'),
        ],
    )]
    public function forcePasswordReset(Request $request, $id)
    {
        return $this->withErrorResponse('Force Reset', 'Failed to force password reset', function () use ($request, $id) {
            $result = $this->adminUserService->forcePasswordReset($id, $request->validate(['store_id' => ['nullable', 'string']])['store_id'] ?? null);

            return response()->json([
                'message' => "Reset link sent to {$result['email']}",
                'email' => $result['email'],
                'temp_password' => null,
            ]);
        });
    }

    #[OA\Post(
        path: '/admin/users/{id}/notify',
        summary: 'Send an in-app notification to a single user',
        tags: ['Admin'],
        security: [['sanctum' => []]],
        parameters: [new OA\Parameter(name: 'id', in: 'path', required: true, schema: new OA\Schema(type: 'string'))],
        requestBody: new OA\RequestBody(required: true, content: new OA\JsonContent(
            required: ['title', 'message'],
            properties: [
                new OA\Property(property: 'title', type: 'string', minLength: 3, maxLength: 100),
                new OA\Property(property: 'message', type: 'string', minLength: 5),
            ],
        )),
        responses: [
            new OA\Response(response: 200, description: 'Sent', content: new OA\JsonContent(ref: '#/components/schemas/MessageOnly')),
            new OA\Response(response: 403, ref: '#/components/responses/Forbidden', description: 'Missing the send_notifications permission'),
            new OA\Response(response: 422, ref: '#/components/responses/ValidationError'),
            new OA\Response(response: 500, ref: '#/components/responses/ServerError'),
        ],
    )]
    public function notifyUser(Request $request, $id)
    {
        $validated = $request->validate([
            'title' => 'required|string|min:3|max:100',
            'message' => 'required|string|min:5',
        ]);

        return $this->withErrorResponse('Notify', 'Failed to send notification', function () use ($id, $validated) {
            $this->adminUserService->notifyUser($id, $validated['message'], $validated['title']);

            return response()->json(['message' => 'Notification sent successfully']);
        });
    }

    #[OA\Post(
        path: '/admin/users/bulk-notify',
        summary: 'Send an in-app notification to a filtered set of users',
        tags: ['Admin'],
        security: [['sanctum' => []]],
        requestBody: new OA\RequestBody(required: true, content: new OA\JsonContent(
            required: ['title', 'message'],
            properties: [
                new OA\Property(property: 'title', type: 'string', minLength: 3, maxLength: 100),
                new OA\Property(property: 'message', type: 'string', minLength: 5),
                new OA\Property(property: 'filters', type: 'object', nullable: true, description: 'search, role, account_type, store_id and signed_in, matched exactly as GET /admin/users matches them (UserListQuery), so the count sent equals that list\'s total'),
            ],
        )),
        responses: [
            new OA\Response(response: 200, description: 'Sent', content: new OA\JsonContent(properties: [
                new OA\Property(property: 'message', type: 'string'),
                new OA\Property(property: 'count', type: 'integer'),
            ])),
            new OA\Response(response: 403, ref: '#/components/responses/Forbidden', description: 'Missing the send_notifications permission'),
            new OA\Response(response: 422, ref: '#/components/responses/ValidationError'),
            new OA\Response(response: 500, ref: '#/components/responses/ServerError'),
        ],
    )]
    public function bulkNotify(Request $request)
    {
        $validated = $request->validate([
            'title' => 'required|string|min:3|max:100',
            'message' => 'required|string|min:5',
            'filters' => 'nullable|array',
            'filters.account_type' => ['nullable', 'string', 'in:'.implode(',', AdminUserService::ACCOUNT_TYPES)],
            'filters.signed_in' => ['nullable', 'string', 'in:'.implode(',', UserListQuery::SIGNED_IN)],
        ]);

        // Read filters off the request, not $validated: adding the nested
        // `filters.account_type` rule makes validated() rebuild `filters` from
        // the nested rules alone, silently dropping `role`/`search`.
        return $this->withErrorResponse('Bulk Notify', 'Failed to send bulk notifications', function () use ($request, $validated) {
            $count = $this->adminUserService->bulkNotify($request->input('filters', []), $validated['message'], $validated['title']);

            return response()->json([
                'message' => "Notification sent to {$count} users successfully",
                'count' => $count,
            ]);
        });
    }
}
