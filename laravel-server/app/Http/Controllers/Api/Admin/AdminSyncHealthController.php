<?php

namespace App\Http\Controllers\Api\Admin;

use App\Models\Store;
use App\Services\Admin\AdminSyncHealthService;
use App\Services\Admin\StoreStatus\StoreSyncDevices;
use App\Services\Admin\StoreStatus\SyncDeviceForgetter;
use Illuminate\Http\Request;
use OpenApi\Attributes as OA;

class AdminSyncHealthController extends AdminBaseController
{
    public function queueState(string $id)
    {
        return response()->json(
            app(\App\Services\Admin\DeviceQueueReportService::class)->forStore($id)
        );
    }

    public function stockDivergence(string $id)
    {
        return response()->json(
            app(\App\Services\Admin\StockDivergenceService::class)->forStore($id)
        );
    }

    public function tableAgreement(string $id)
    {
        return response()->json(
            app(\App\Services\Admin\TableAgreementService::class)->forStore($id)
        );
    }

    #[OA\Get(
        path: '/admin/stores/{id}/sync-devices',
        summary: "One row per device of a store from its queue, stock and table reports, with live and stopped devices apart; stock at cost for super_admin only",
        tags: ['Admin'],
        security: [['sanctum' => []]],
        parameters: [new OA\Parameter(name: 'id', in: 'path', required: true, schema: new OA\Schema(type: 'string'))],
        responses: [
            new OA\Response(response: 200, description: 'summary, devices, stopped', content: new OA\JsonContent(type: 'object')),
            new OA\Response(response: 403, ref: '#/components/responses/Forbidden', description: 'Without view_platform_health'),
            new OA\Response(response: 404, description: 'Unknown store'),
        ],
    )]
    public function syncDevices(Request $request, string $id)
    {
        $store = Store::withTrashed()->findOrFail($id);

        return response()->json(
            app(StoreSyncDevices::class)->forStore($store, (bool) $request->user()?->hasRole('super_admin'))
        );
    }

    #[OA\Delete(
        path: '/admin/stores/{id}/sync-devices/{deviceId}',
        summary: "Forget a stopped device's queue, stock and table reports for this store; never touches the device",
        tags: ['Admin'],
        security: [['sanctum' => []]],
        parameters: [
            new OA\Parameter(name: 'id', in: 'path', required: true, schema: new OA\Schema(type: 'string')),
            new OA\Parameter(name: 'deviceId', in: 'path', required: true, schema: new OA\Schema(type: 'string')),
        ],
        responses: [
            new OA\Response(response: 200, description: 'deleted: {queue, stock, table}', content: new OA\JsonContent(type: 'object')),
            new OA\Response(response: 403, ref: '#/components/responses/Forbidden', description: 'Non-super_admin'),
            new OA\Response(response: 404, description: 'The store holds no report from this device'),
            new OA\Response(response: 422, description: 'The device reported recently and is still in use'),
        ],
    )]
    public function forgetSyncDevice(Request $request, string $id, string $deviceId)
    {
        $deleted = app(SyncDeviceForgetter::class)->forget($id, $deviceId, $request->user());

        abort_if($deleted === null, 404);

        return response()->json(['deleted' => $deleted]);
    }

    public function deleteTableReport(string $id, string $deviceId)
    {
        $deleted = app(\App\Services\Admin\TableAgreementService::class)->forget($id, $deviceId);
        \App\Services\Admin\StoreStatus\StoreStatusSnapshotWriter::refreshLater($id);

        return response()->json(['deleted' => $deleted]);
    }

    public function deleteStockReport(string $id, string $deviceId)
    {
        $deleted = app(\App\Services\Admin\StockDivergenceService::class)->forget($id, $deviceId);
        \App\Services\Admin\StoreStatus\StoreStatusSnapshotWriter::refreshLater($id);

        return response()->json(['deleted' => $deleted]);
    }

    public function renameDevice(Request $request, string $id, string $deviceId)
    {
        $validated = $request->validate([
            'nickname' => ['nullable', 'string', 'max:60'],
        ]);

        abort_if(strlen($deviceId) > 255, 404);
        abort_unless(\App\Models\Store::withTrashed()->whereKey($id)->exists(), 404);

        app(\App\Services\Admin\DeviceNicknameService::class)
            ->set($id, $deviceId, $validated['nickname'] ?? null);

        return response()->json(['ok' => true]);
    }

    protected $syncHealthService;

    public function __construct(AdminSyncHealthService $syncHealthService)
    {
        $this->syncHealthService = $syncHealthService;
    }

    #[OA\Get(
        path: '/admin/sync/health',
        summary: 'Platform-wide sync health: success rate, failure reasons, worst-affected stores',
        tags: ['Admin'],
        security: [['sanctum' => []]],
        responses: [
            new OA\Response(response: 200, description: 'Sync health summary', content: new OA\JsonContent(type: 'object')),
            new OA\Response(response: 403, ref: '#/components/responses/Forbidden', description: 'Non-super_admin'),
            new OA\Response(response: 500, ref: '#/components/responses/ServerError'),
        ],
    )]
    public function summary(Request $request)
    {
        return $this->withErrorResponse('Sync Health', 'Failed to fetch sync health', function () {
            return response()->json($this->syncHealthService->platformSummary());
        });
    }

    #[OA\Get(
        path: '/admin/sync/stores/{id}',
        summary: "One store's recent sync failures and daily accepted/refused series",
        tags: ['Admin'],
        security: [['sanctum' => []]],
        parameters: [
            new OA\Parameter(name: 'id', in: 'path', required: true, schema: new OA\Schema(type: 'string')),
            new OA\Parameter(name: 'page', in: 'query', schema: new OA\Schema(type: 'integer', default: 1)),
            new OA\Parameter(name: 'reason', in: 'query', schema: new OA\Schema(type: 'string')),
        ],
        responses: [
            new OA\Response(response: 200, description: 'Store sync health', content: new OA\JsonContent(type: 'object')),
            new OA\Response(response: 403, ref: '#/components/responses/Forbidden', description: 'Non-super_admin'),
        ],
    )]
    public function store(Request $request, string $id)
    {
        return $this->withErrorResponse('Sync Health', 'Failed to fetch store sync health', function () use ($request, $id) {
            return response()->json(
                $this->syncHealthService->storeHealth($id, (int) $request->query('page', 1), is_string($request->query('reason')) ? $request->query('reason') : null)
            );
        });
    }
}
