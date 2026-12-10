<?php

namespace App\Http\Controllers\Api\Admin;

use App\Services\Admin\AdminStoreProfileService;
use App\Support\StoreTypes;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use OpenApi\Attributes as OA;

class AdminStoreProfileController extends AdminBaseController
{
    public function __construct(private AdminStoreProfileService $storeProfileService) {}

    #[OA\Put(
        path: '/admin/stores/{id}',
        summary: 'Update store profile details (super_admin only)',
        tags: ['Admin'],
        security: [['sanctum' => []]],
        parameters: [new OA\Parameter(name: 'id', in: 'path', required: true, schema: new OA\Schema(type: 'string'))],
        requestBody: new OA\RequestBody(required: true, content: new OA\JsonContent(type: 'object')),
        responses: [
            new OA\Response(response: 200, description: 'Store profile updated', content: new OA\JsonContent(type: 'object')),
            new OA\Response(response: 403, ref: '#/components/responses/Forbidden', description: 'Super admin only'),
            new OA\Response(response: 404, description: 'No store with that id'),
            new OA\Response(response: 422, ref: '#/components/responses/ValidationError'),
            new OA\Response(response: 500, ref: '#/components/responses/ServerError'),
        ],
    )]
    public function update(Request $request, string $id)
    {
        $validated = $request->validate([
            'name' => 'sometimes|required|string|min:2|max:255',
            'store_type' => ['sometimes', 'nullable', 'string', Rule::in(StoreTypes::ACCEPTED_IDS)],
            'address' => 'sometimes|nullable|string|max:500',
            'location' => 'sometimes|nullable|string|max:255',
            'phone' => 'sometimes|nullable|string|max:50',
            'email' => 'sometimes|nullable|email|max:255',
            'currency' => 'sometimes|required|string|size:3',
            'timezone' => ['sometimes', 'required', 'string', 'timezone:all'],
            'vat_percentage' => 'sometimes|nullable|numeric|min:0|max:100',
            'pcn_license' => 'sometimes|nullable|string|max:100',
            'registration_number' => 'sometimes|nullable|string|max:100',
            'status' => 'prohibited',
            'user_id' => 'prohibited',
            'store_slug' => 'prohibited',
            'is_demo' => 'prohibited',
            'subscription_tier' => 'prohibited',
            'paystack_subaccount_code' => 'prohibited',
            'paystack_subaccount_country' => 'prohibited',
            'paystack_bank_code' => 'prohibited',
            'paystack_account_number_last4' => 'prohibited',
        ]);

        $store = \App\Models\Store::withTrashed()->find($id);
        if (! $store) {
            return response()->json(['error' => 'Store not found'], 404);
        }

        return $this->withErrorResponse('Update Store Profile', 'Failed to update store profile', function () use ($request, $validated, $id) {
            $store = $this->storeProfileService->updateStoreProfile($id, $validated, (string) $request->user()->id);

            return response()->json([
                'message' => 'Store profile updated successfully',
                'store' => $store,
            ]);
        });
    }
}
