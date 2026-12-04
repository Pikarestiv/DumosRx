<?php

namespace App\Http\Controllers\Api\Admin;

use App\Models\Store;
use App\Models\User;
use App\Services\Referral\ReferralRewardService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use OpenApi\Attributes as OA;

class AdminReferralRewardController extends AdminBaseController
{
    public function __construct(private ReferralRewardService $rewards) {}

    #[OA\Get(
        path: '/admin/users/{id}/referral-reward-preview',
        summary: "Whether a manual paid activation for this user can award their referrer's standard reward",
        tags: ['Admin: Referrals'],
        security: [['sanctum' => []]],
        parameters: [new OA\Parameter(name: 'id', in: 'path', description: 'User ID', required: true, schema: new OA\Schema(type: 'string'))],
        responses: [
            new OA\Response(response: 200, description: 'Preview', content: new OA\JsonContent(ref: '#/components/schemas/ReferralRewardPreview')),
            new OA\Response(response: 404, description: 'User not found'),
        ],
    )]
    public function forUser(Request $request, string $id): JsonResponse
    {
        return $this->preview($request, User::findOrFail($id));
    }

    #[OA\Get(
        path: '/admin/stores/{id}/referral-reward-preview',
        summary: "Whether a manual paid activation for this store can award its owner's referrer the standard reward",
        tags: ['Admin: Referrals'],
        security: [['sanctum' => []]],
        parameters: [new OA\Parameter(name: 'id', in: 'path', description: 'Store ID', required: true, schema: new OA\Schema(type: 'string'))],
        responses: [
            new OA\Response(response: 200, description: 'Preview', content: new OA\JsonContent(ref: '#/components/schemas/ReferralRewardPreview')),
            new OA\Response(response: 404, description: 'Store or its owner not found'),
        ],
    )]
    public function forStore(Request $request, string $id): JsonResponse
    {
        $owner = Store::findOrFail($id)->user;
        abort_if(! $owner, 404, 'Store has no owner.');

        return $this->preview($request, $owner);
    }

    private function preview(Request $request, User $user): JsonResponse
    {
        $preview = $this->rewards->preview($user);

        if (! $request->user()->hasRole('super_admin')) {
            $preview['eligible'] = false;
            $preview['reason'] = 'Only a super admin can award a referral reward.';
        }

        return response()->json($preview);
    }
}
