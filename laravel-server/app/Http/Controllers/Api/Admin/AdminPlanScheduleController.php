<?php

namespace App\Http\Controllers\Api\Admin;

use App\Models\Store;
use App\Models\User;
use App\Services\Admin\AdminPlanScheduleService;
use Illuminate\Http\JsonResponse;
use OpenApi\Attributes as OA;

class AdminPlanScheduleController extends AdminBaseController
{
    public function __construct(private AdminPlanScheduleService $schedule) {}

    #[OA\Get(
        path: '/admin/stores/{id}/plan-schedule',
        summary: "The store owner's current subscription and any plan queued to start after it",
        tags: ['Admin'],
        security: [['sanctum' => []]],
        parameters: [new OA\Parameter(name: 'id', in: 'path', description: 'Store ID', required: true, schema: new OA\Schema(type: 'string'))],
        responses: [
            new OA\Response(response: 200, description: 'Schedule', content: new OA\JsonContent(ref: '#/components/schemas/AdminPlanSchedule')),
            new OA\Response(response: 403, ref: '#/components/responses/Forbidden'),
            new OA\Response(response: 404, description: 'Store or its owner not found'),
        ],
    )]
    public function forStore(string $id): JsonResponse
    {
        return response()->json($this->schedule->schedule($this->storeOwner(Store::findOrFail($id))));
    }

    #[OA\Get(
        path: '/admin/users/{id}/plan-schedule',
        summary: "The user's current subscription and any plan queued to start after it",
        tags: ['Admin'],
        security: [['sanctum' => []]],
        parameters: [new OA\Parameter(name: 'id', in: 'path', description: 'User ID', required: true, schema: new OA\Schema(type: 'string'))],
        responses: [
            new OA\Response(response: 200, description: 'Schedule', content: new OA\JsonContent(ref: '#/components/schemas/AdminPlanSchedule')),
            new OA\Response(response: 403, ref: '#/components/responses/Forbidden'),
            new OA\Response(response: 404, description: 'User not found'),
        ],
    )]
    public function forUser(string $id): JsonResponse
    {
        return response()->json($this->schedule->schedule(User::findOrFail($id)));
    }

    #[OA\Post(
        path: '/admin/stores/{id}/end-trial',
        summary: "End the store owner's active free trial now",
        description: 'Expires the active trial (end_date set to now); paid subscriptions are untouched. A plan queued behind the trial moves forward to the end of any other plan still covering the account (starting immediately when none does) and keeps its full term; with nothing covering and nothing queued the account drops to Free (trials get no grace).',
        tags: ['Admin'],
        security: [['sanctum' => []]],
        parameters: [new OA\Parameter(name: 'id', in: 'path', description: 'Store ID', required: true, schema: new OA\Schema(type: 'string'))],
        responses: [
            new OA\Response(response: 200, description: 'Ended', content: new OA\JsonContent(ref: '#/components/schemas/MessageOnly')),
            new OA\Response(response: 403, ref: '#/components/responses/Forbidden'),
            new OA\Response(response: 404, description: 'Store or its owner not found'),
            new OA\Response(response: 422, ref: '#/components/responses/ValidationError', description: 'No active free trial'),
        ],
    )]
    public function endStoreTrial(string $id): JsonResponse
    {
        $store = Store::findOrFail($id);
        $this->schedule->endTrial($this->storeOwner($store), "{$store->name} ({$store->id})");

        return response()->json(['message' => 'Trial ended']);
    }

    #[OA\Post(
        path: '/admin/users/{id}/end-trial',
        summary: "End the user's active free trial now",
        description: 'Same semantics as `/admin/stores/{id}/end-trial`.',
        tags: ['Admin'],
        security: [['sanctum' => []]],
        parameters: [new OA\Parameter(name: 'id', in: 'path', description: 'User ID', required: true, schema: new OA\Schema(type: 'string'))],
        responses: [
            new OA\Response(response: 200, description: 'Ended', content: new OA\JsonContent(ref: '#/components/schemas/MessageOnly')),
            new OA\Response(response: 403, ref: '#/components/responses/Forbidden'),
            new OA\Response(response: 404, description: 'User not found'),
            new OA\Response(response: 422, ref: '#/components/responses/ValidationError', description: 'No active free trial'),
        ],
    )]
    public function endUserTrial(string $id): JsonResponse
    {
        $user = User::findOrFail($id);
        $this->schedule->endTrial($user, "user {$user->email} ({$user->id})");

        return response()->json(['message' => 'Trial ended']);
    }

    private function storeOwner(Store $store): User
    {
        $owner = $store->user;
        abort_if(! $owner, 404, 'Store has no owner.');

        return $owner;
    }
}
