<?php

namespace App\Http\Controllers\Api\Web;

use App\Http\Controllers\Controller;
use App\Models\Store;
use App\Models\UserDevice;
use App\Services\Admin\Concerns\ResolvesDeviceLabels;
use App\Services\Admin\DeviceNicknameService;
use Illuminate\Http\Request;
use OpenApi\Attributes as OA;

class SessionController extends Controller
{
    use ResolvesDeviceLabels;

    #[OA\Get(
        path: '/sessions',
        summary: "List the caller's active login sessions (Sanctum tokens)",
        tags: ['Sessions'],
        security: [['sanctum' => []]],
        responses: [
            new OA\Response(response: 200, description: 'Sessions, newest-used first', content: new OA\JsonContent(type: 'array', items: new OA\Items(properties: [
                new OA\Property(property: 'id', type: 'string'),
                new OA\Property(property: 'name', type: 'string', description: 'Device name given at login'),
                new OA\Property(property: 'device_id', type: 'string', nullable: true, description: 'Stable DRX-... device identifier'),
                new OA\Property(property: 'ip_address', type: 'string', nullable: true),
                new OA\Property(property: 'user_agent', type: 'string', nullable: true),
                new OA\Property(property: 'last_used_at', type: 'string', format: 'date-time', nullable: true),
                new OA\Property(property: 'created_at', type: 'string', format: 'date-time'),
                new OA\Property(property: 'is_current', type: 'boolean'),
            ]))),
            new OA\Response(response: 401, ref: '#/components/responses/Unauthorized'),
        ],
    )]
    public function index(Request $request)
    {
        $user = $request->user();
        $tokens = $user->tokens()->where('name', '!=', \App\Services\Auth\TillTokenRotator::ROTATED_NAME)->orderBy('last_used_at', 'desc')->get();

        $currentProvider = $user->currentAccessToken();

        $sessions = $tokens->map(function ($token) use ($user, $currentProvider) {
            $isCurrent = $currentProvider->id === $token->id;
            $deviceId = $token->device_id;
            if (! $deviceId) {
                $userDevice = \App\Models\UserDevice::where('user_id', $user->id)->orderByDesc('last_synced_at')->first();
                if ($userDevice && $token->name !== 'web') {
                    $deviceId = $userDevice->device_id;
                }
            }

            $store = $this->branchOf($user->id, $deviceId);

            return [
                'id' => $token->id,
                'name' => $token->name,
                'device_id' => $deviceId,
                'store_id' => $store?->id,
                'store_name' => $store?->name,
                'device_label' => $store ? $this->deviceLabel($store->id, $deviceId) : null,
                'ip_address' => $token->ip_address,
                'user_agent' => $token->user_agent,
                'last_used_at' => $token->last_used_at,
                'created_at' => $token->created_at,
                'is_current' => $isCurrent,
            ];
        });

        return response()->json($sessions);
    }

    #[OA\Delete(
        path: '/sessions/{id}',
        summary: 'Revoke a specific session (log another device out)',
        description: 'Cannot revoke the session making the request; use `/logout` for that.',
        tags: ['Sessions'],
        security: [['sanctum' => []]],
        parameters: [new OA\Parameter(name: 'id', in: 'path', required: true, schema: new OA\Schema(type: 'string'))],
        responses: [
            new OA\Response(response: 200, description: 'Revoked', content: new OA\JsonContent(ref: '#/components/schemas/MessageOnly')),
            new OA\Response(response: 401, ref: '#/components/responses/Unauthorized'),
            new OA\Response(response: 403, description: 'Attempted to revoke the current session', content: new OA\JsonContent(ref: '#/components/schemas/MessageOnly')),
            new OA\Response(response: 404, ref: '#/components/responses/NotFound'),
        ],
    )]
    public function destroy(Request $request, $id)
    {
        $token = $request->user()->tokens()->where('id', $id)->first();

        if (! $token) {
            return response()->json(['message' => 'Session not found'], 404);
        }

        // Prevent deleting the current session using this endpoint
        if ($request->user()->currentAccessToken()->id === $token->id) {
            return response()->json(['message' => 'Cannot revoke current session. Use logout instead.'], 403);
        }

        $token->delete();

        return response()->json(['message' => 'Session revoked successfully']);
    }

    #[OA\Post(
        path: '/sessions/revoke-all',
        summary: 'Revoke every other session, keeping only the current one',
        tags: ['Sessions'],
        security: [['sanctum' => []]],
        responses: [
            new OA\Response(response: 200, description: 'Revoked', content: new OA\JsonContent(ref: '#/components/schemas/MessageOnly')),
            new OA\Response(response: 401, ref: '#/components/responses/Unauthorized'),
        ],
    )]
    public function revokeAll(Request $request)
    {
        $currentTokenId = $request->user()->currentAccessToken()->id;

        $request->user()->tokens()->where('id', '!=', $currentTokenId)->delete();

        return response()->json(['message' => 'All other sessions revoked successfully']);
    }

    public function rename(Request $request, $id)
    {
        $validated = $request->validate(['name' => ['nullable', 'string', 'max:60']]);
        $user = $request->user();
        $token = $user->tokens()->where('id', $id)->first();

        if (! $token) {
            return response()->json(['message' => 'Session not found'], 404);
        }

        $store = $this->branchOf($user->id, $token->device_id);
        if (! $store) {
            return response()->json(['message' => "This device hasn't synced yet, so it can't be renamed."], 422);
        }

        if ($store->user_id !== $user->id) {
            return response()->json(['message' => 'Only the owner can rename devices.'], 403);
        }

        app(DeviceNicknameService::class)->set($store->id, $token->device_id, $validated['name'] ?? null);

        return response()->json(['message' => 'Device renamed']);
    }

    private function branchOf(string $userId, ?string $deviceId): ?Store
    {
        if (! $deviceId) {
            return null;
        }

        $storeId = UserDevice::where('user_id', $userId)->where('device_id', $deviceId)
            ->whereNotNull('store_id')->orderByDesc('last_synced_at')->value('store_id');

        return $storeId ? Store::find($storeId) : null;
    }
}
