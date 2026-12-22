<?php

namespace App\Http\Controllers\Api;

use App\Exceptions\OnlineOrderRefusal;
use App\Http\Controllers\Concerns\ResolvesOnlineOrderStore;
use App\Http\Controllers\Controller;
use App\Models\OnlineOrderDuplicateSale;
use App\Models\Sale;
use App\Models\Store;
use App\Services\OnlineOrders\OnlineOrderActor;
use App\Services\OnlineOrders\OnlineOrderAudit;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use OpenApi\Attributes as OA;

/**
 * Phantom repair (online-order design section 10, D-32): the server, not the till, decides which
 * local sale is a refused duplicate; the till then purges it and reports back.
 */
class OnlineOrderDuplicateSaleController extends Controller
{
    use ResolvesOnlineOrderStore;

    #[OA\Get(path: '/app/online-orders/duplicate-sales', summary: "This till's refused duplicate online-order sales still awaiting repair", tags: ['Online Orders'], security: [['sanctum' => []]],
        responses: [new OA\Response(response: 200, description: 'duplicates')])]
    public function index(Request $request): JsonResponse
    {
        [$storeId, $actor] = $this->context($request);

        $rows = OnlineOrderDuplicateSale::where('store_id', $storeId)
            ->where('device_id', $actor->requireDevice())
            ->whereNull('repaired_at')
            ->limit(50)
            ->get(['sale_id', 'online_order_id', 'device_label', 'detected_at']);

        return response()->json(['duplicates' => $rows]);
    }

    #[OA\Post(path: '/app/online-orders/duplicate-sales/{saleId}/verify', summary: 'Confirm a local sale is a refused duplicate absent from the cloud', tags: ['Online Orders'], security: [['sanctum' => []]],
        parameters: [new OA\Parameter(name: 'saleId', in: 'path', required: true, schema: new OA\Schema(type: 'string'))],
        responses: [new OA\Response(response: 200, description: 'refused_ids'), new OA\Response(response: 409, description: 'sale_is_real or already_repaired')])]
    public function verify(Request $request, string $saleId): JsonResponse
    {
        [$storeId, $actor] = $this->context($request);
        $actor->authorize('void_refund_sales');
        $duplicate = OnlineOrderDuplicateSale::where('store_id', $storeId)->where('sale_id', $saleId)->firstOrFail();

        if (Sale::withTrashed()->whereKey($saleId)->exists()) {
            \Illuminate\Support\Facades\Log::warning('online_order_duplicate_verify_refused', ['sale_id' => $saleId, 'store_id' => $storeId]);
            throw new OnlineOrderRefusal('sale_is_real', 'This sale is real: the cloud holds it. Nothing will be removed.');
        }
        if ($duplicate->repaired_at !== null) {
            throw new OnlineOrderRefusal('already_repaired', 'This duplicate was already removed from this till.');
        }

        return response()->json(['sale_id' => $saleId, 'online_order_id' => $duplicate->online_order_id, 'refused_ids' => $duplicate->refused_ids ?? []]);
    }

    #[OA\Post(path: '/app/online-orders/duplicate-sales/{saleId}/repaired', summary: 'Record that a till purged a refused duplicate sale', tags: ['Online Orders'], security: [['sanctum' => []]],
        parameters: [new OA\Parameter(name: 'saleId', in: 'path', required: true, schema: new OA\Schema(type: 'string'))],
        responses: [new OA\Response(response: 200, description: 'Stamped once; repeats are no-ops')])]
    public function repaired(Request $request, string $saleId): JsonResponse
    {
        [$storeId, $actor] = $this->context($request);
        $actor->authorize('void_refund_sales');
        $counts = $request->validate(['row_counts' => 'sometimes|array'])['row_counts'] ?? [];

        $duplicate = DB::transaction(function () use ($storeId, $saleId, $actor, $counts) {
            $duplicate = OnlineOrderDuplicateSale::where('store_id', $storeId)->where('sale_id', $saleId)->lockForUpdate()->firstOrFail();
            if ($duplicate->repaired_at === null) {
                $duplicate->forceFill(['repaired_at' => now(), 'repaired_by_user_id' => $actor->user->id, 'repaired_device_id' => $actor->deviceId])->save();
                $order = $duplicate->order()->withTrashed()->first();
                if ($order) {
                    OnlineOrderAudit::log('ONLINE_ORDER_DUPLICATE_REPAIRED', $order, $actor, ['sale_id' => $saleId, 'row_counts' => $counts]);
                }
            }

            return $duplicate;
        });

        return response()->json(['repaired_at' => $duplicate->repaired_at->toIso8601String()]);
    }

    /** @return array{0: string, 1: OnlineOrderActor} */
    private function context(Request $request): array
    {
        $storeId = $this->resolveOrderStoreId($request);
        abort_if(! $storeId, 400, 'No store associated');

        return [$storeId, OnlineOrderActor::resolve($request, Store::findOrFail($storeId))];
    }
}
