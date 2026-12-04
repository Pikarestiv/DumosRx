<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\ReferralCreditTransaction;
use App\Models\SystemConfig;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use OpenApi\Attributes as OA;

class ReferralController extends Controller
{
    #[OA\Get(
        path: '/admin/referrals/summary',
        summary: 'Platform-wide referral program totals',
        tags: ['Admin: Referrals'],
        security: [['sanctum' => []]],
        responses: [
            new OA\Response(response: 200, description: 'Summary', content: new OA\JsonContent(properties: [
                new OA\Property(property: 'total_referrals', type: 'integer'),
                new OA\Property(property: 'total_credits_earned', type: 'number'),
                new OA\Property(property: 'total_credits_spent', type: 'number'),
                new OA\Property(property: 'active_referrers', type: 'integer'),
            ])),
            new OA\Response(response: 401, ref: '#/components/responses/Unauthorized'),
        ],
    )]
    public function getSummary()
    {
        $totalReferrals = User::whereNotNull('referred_by_id')->count();

        $totalCreditsEarned = ReferralCreditTransaction::where('type', 'earned')->sum('amount');
        $totalCreditsSpent = ReferralCreditTransaction::where('type', 'spent')->sum('amount');

        $activeReferrersCount = User::whereHas('referrals')->count();

        return response()->json([
            'total_referrals' => $totalReferrals,
            'total_credits_earned' => (float) $totalCreditsEarned,
            'total_credits_spent' => (float) $totalCreditsSpent,
            'active_referrers' => $activeReferrersCount,
        ]);
    }

    #[OA\Get(
        path: '/admin/referrals',
        summary: 'List users who were referred by someone',
        tags: ['Admin: Referrals'],
        security: [['sanctum' => []]],
        parameters: [
            new OA\Parameter(name: 'referrer_id', in: 'query', required: false, description: 'Only users referred by this user', schema: new OA\Schema(type: 'string', format: 'uuid')),
            new OA\Parameter(name: 'per_page', in: 'query', required: false, schema: new OA\Schema(type: 'integer', minimum: 1, maximum: 50, default: 20)),
        ],
        responses: [
            new OA\Response(response: 200, description: 'Paginated referred users, with referrer/store eager-loaded', content: new OA\JsonContent(type: 'object')),
            new OA\Response(response: 401, ref: '#/components/responses/Unauthorized'),
        ],
    )]
    public function getReferrals(Request $request)
    {
        $request->validate([
            'referrer_id' => 'nullable|uuid',
            'per_page' => 'nullable|integer|min:1|max:50',
        ]);

        $referrals = User::whereNotNull('referred_by_id')
            ->when($request->referrer_id, fn ($query, $referrerId) => $query->where('referred_by_id', $referrerId))
            ->with(['referredBy', 'store'])
            ->orderBy('created_at', 'desc')
            ->paginate((int) $request->input('per_page', 20));

        return response()->json($this->paginated($referrals));
    }

    #[OA\Get(
        path: '/admin/referrals/transactions',
        summary: 'List referral credit transactions',
        tags: ['Admin: Referrals'],
        security: [['sanctum' => []]],
        responses: [
            new OA\Response(response: 200, description: 'Paginated transactions', content: new OA\JsonContent(type: 'object')),
            new OA\Response(response: 401, ref: '#/components/responses/Unauthorized'),
        ],
    )]
    public function getTransactions()
    {
        $txns = ReferralCreditTransaction::with(['user', 'referredUser'])
            ->orderBy('created_at', 'desc')
            ->paginate(20);

        return response()->json($this->paginated($txns));
    }

    /**
     * Re-shape a paginator into the { data, meta } envelope the rest of the
     * admin API uses (see AdminUserService), so the superadmin tables can
     * actually page through these lists. The raw paginator's flat keys were
     * never read by the UI, which meant the credit audit log silently showed
     * only the 20 most recent entries.
     */
    private function paginated(\Illuminate\Contracts\Pagination\LengthAwarePaginator $paginator): array
    {
        return [
            'data' => $paginator->items(),
            'meta' => [
                'current_page' => $paginator->currentPage(),
                'last_page' => $paginator->lastPage(),
                'total' => $paginator->total(),
                'per_page' => $paginator->perPage(),
            ],
        ];
    }

    #[OA\Post(
        path: '/admin/referrals/adjust-credits',
        summary: "Manually adjust a user's referral credit balance",
        tags: ['Admin: Referrals'],
        security: [['sanctum' => []]],
        requestBody: new OA\RequestBody(required: true, content: new OA\JsonContent(
            required: ['user_id', 'amount', 'type', 'description'],
            properties: [
                new OA\Property(property: 'user_id', type: 'string', format: 'uuid'),
                new OA\Property(property: 'amount', type: 'number', minimum: 0.01, description: 'Always positive; `type` carries the direction.'),
                new OA\Property(property: 'type', type: 'string', enum: ['earned', 'spent', 'admin_adjustment']),
                new OA\Property(property: 'description', type: 'string', maxLength: 255),
                new OA\Property(property: 'referred_user_id', type: 'string', format: 'uuid', nullable: true, description: 'Links the ledger row to the referral it rewards. Must be a user referred by `user_id`; not allowed with type `spent`.'),
                new OA\Property(property: 'reference', type: 'string', maxLength: 100, nullable: true, description: 'Payment or bank reference, appended to the description as "(ref: ...)".'),
            ],
        )),
        responses: [
            new OA\Response(response: 200, description: 'Adjusted', content: new OA\JsonContent(properties: [
                new OA\Property(property: 'message', type: 'string'),
                new OA\Property(property: 'referral_credits', type: 'number'),
            ])),
            new OA\Response(response: 400, description: 'Insufficient credits to deduct', content: new OA\JsonContent(ref: '#/components/schemas/MessageOnly')),
            new OA\Response(response: 401, ref: '#/components/responses/Unauthorized'),
            new OA\Response(response: 422, ref: '#/components/responses/ValidationError'),
        ],
    )]
    public function adjustCredits(Request $request)
    {
        $request->validate([
            'user_id' => 'required|uuid|exists:users,id',
            'amount' => 'required|numeric|min:0.01',
            'type' => 'required|in:earned,spent,admin_adjustment',
            'description' => 'required|string|max:255',
            'referred_user_id' => [
                'nullable', 'uuid', 'exists:users,id', 'prohibited_if:type,spent',
                function (string $attribute, mixed $value, \Closure $fail) use ($request) {
                    if (User::whereKey($value)->value('referred_by_id') !== $request->user_id) {
                        $fail('That user was not referred by the account being credited.');
                    }
                },
            ],
            'reference' => 'nullable|string|max:100',
        ]);

        /** @var User $user */
        $user = User::findOrFail($request->user_id);
        $amount = (float) $request->amount;
        $reference = $request->filled('reference') ? trim($request->reference) : null;
        $description = '[Admin Adjustment] '.$request->description.($reference ? " (ref: {$reference})" : '');
        $referredUser = $request->referred_user_id ? User::find($request->referred_user_id) : null;

        if ($request->type === 'spent') {
            if ($user->referral_credits < $amount) {
                return response()->json(['message' => 'User does not have enough credits to deduct.'], 400);
            }
            $user->deductCredits($amount, $description);
        } else {
            $user->addCredits($amount, $description, $referredUser?->id, $request->type);
        }

        ActivityLog::create([
            'user_id' => Auth::id(),
            'action' => 'ADJUST_REFERRAL_CREDITS',
            'description' => "Referral credits {$request->type} {$amount} for {$user->email} ({$user->id})"
                .($referredUser ? ", for referral {$referredUser->email} ({$referredUser->id})" : '')
                .($reference ? ", ref {$reference}" : ''),
        ]);

        return response()->json([
            'message' => 'Credits adjusted successfully.',
            'referral_credits' => $user->referral_credits,
        ]);
    }

    #[OA\Get(
        path: '/admin/referrals/settings',
        summary: 'Get referral program configuration',
        tags: ['Admin: Referrals'],
        security: [['sanctum' => []]],
        responses: [
            new OA\Response(response: 200, description: 'Settings', content: new OA\JsonContent(properties: [
                new OA\Property(property: 'enabled', type: 'boolean'),
                new OA\Property(property: 'reward_percentage', type: 'number'),
                new OA\Property(property: 'reward_trigger', type: 'string', enum: ['first', 'recurring']),
                new OA\Property(property: 'allow_full_credit_payment', type: 'boolean'),
            ])),
            new OA\Response(response: 401, ref: '#/components/responses/Unauthorized'),
        ],
    )]
    public function getSettings()
    {
        $config = SystemConfig::getVal('referral_program', [
            'enabled' => true,
            'reward_percentage' => 10.0,
            'reward_trigger' => 'recurring',
            'allow_full_credit_payment' => true,
        ]);

        return response()->json($config);
    }

    #[OA\Put(
        path: '/admin/referrals/settings',
        summary: 'Update referral program configuration',
        tags: ['Admin: Referrals'],
        security: [['sanctum' => []]],
        requestBody: new OA\RequestBody(required: true, content: new OA\JsonContent(
            required: ['enabled', 'reward_percentage', 'reward_trigger', 'allow_full_credit_payment'],
            properties: [
                new OA\Property(property: 'enabled', type: 'boolean'),
                new OA\Property(property: 'reward_percentage', type: 'number', minimum: 0, maximum: 100),
                new OA\Property(property: 'reward_trigger', type: 'string', enum: ['first', 'recurring']),
                new OA\Property(property: 'allow_full_credit_payment', type: 'boolean'),
            ],
        )),
        responses: [
            new OA\Response(response: 200, description: 'Updated', content: new OA\JsonContent(properties: [
                new OA\Property(property: 'message', type: 'string'),
                new OA\Property(property: 'settings', type: 'object'),
            ])),
            new OA\Response(response: 401, ref: '#/components/responses/Unauthorized'),
            new OA\Response(response: 422, ref: '#/components/responses/ValidationError'),
        ],
    )]
    public function updateSettings(Request $request)
    {
        $request->validate([
            'enabled' => 'required|boolean',
            'reward_percentage' => 'required|numeric|min:0|max:100',
            'reward_trigger' => 'required|in:first,recurring',
            'allow_full_credit_payment' => 'required|boolean',
        ]);

        $config = SystemConfig::setVal('referral_program', [
            'enabled' => $request->boolean('enabled'),
            'reward_percentage' => (float) $request->reward_percentage,
            'reward_trigger' => $request->reward_trigger,
            'allow_full_credit_payment' => $request->boolean('allow_full_credit_payment'),
        ]);

        return response()->json([
            'message' => 'Referral settings updated successfully.',
            'settings' => $config->value,
        ]);
    }
}
