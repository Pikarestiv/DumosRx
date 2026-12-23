<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Concerns\ResolvesOnlineOrderStore;
use App\Http\Controllers\Controller;
use App\Models\OnlineOrder;
use App\Models\Store;
use App\Services\OnlineOrders\OnlineOrderActor;
use App\Services\OnlineOrders\OnlineOrderClaimService;
use App\Services\OnlineOrders\OnlineOrderCompletionService;
use App\Services\OnlineOrders\OnlineOrderPresenter;
use App\Services\OnlineOrders\OnlineOrderRecoveryService;
use App\Services\OnlineOrders\OnlineOrderTransitions;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use OpenApi\Attributes as OA;

/**
 * Server-first fulfilment (online-order design 5.4): claim, renew, release, takeover, complete,
 * cancel, recover and resume. Each runs under a lock on the order row in its service.
 */
class OnlineOrderFulfilmentController extends Controller
{
    use ResolvesOnlineOrderStore;

    public function __construct(
        private readonly OnlineOrderClaimService $claims,
        private readonly OnlineOrderPresenter $presenter,
    ) {}

    #[OA\Post(path: '/app/online-orders/{id}/claim', summary: 'Take the 5-minute fulfilment lease on a pending order', tags: ['Online Orders'], security: [['sanctum' => []]],
        parameters: [new OA\Parameter(name: 'id', in: 'path', required: true, schema: new OA\Schema(type: 'string'))],
        responses: [new OA\Response(response: 200, description: 'Claimed: claim_token, fulfilment_sale_id, claim_expires_at, hold_ends_at, order'), new OA\Response(response: 409, description: 'not_pending, claimed or sale_exists')])]
    public function claim(Request $request, string $id): JsonResponse
    {
        [$storeId, $actor] = $this->context($request);
        $actor->gate('process_sales', 'claim');

        return $this->claimed($this->claims->claim($storeId, $id, $actor));
    }

    #[OA\Post(path: '/app/online-orders/{id}/claim/takeover', summary: 'Replace a live claim held by someone else (owner or manage_online_store)', tags: ['Online Orders'], security: [['sanctum' => []]],
        parameters: [new OA\Parameter(name: 'id', in: 'path', required: true, schema: new OA\Schema(type: 'string'))],
        responses: [new OA\Response(response: 200, description: 'Claimed'), new OA\Response(response: 403, description: 'Not owner or manager')])]
    public function takeover(Request $request, string $id): JsonResponse
    {
        [$storeId, $actor] = $this->context($request);
        $actor->authorize('manage_online_store');

        return $this->claimed($this->claims->claim($storeId, $id, $actor, takeover: true));
    }

    #[OA\Post(path: '/app/online-orders/{id}/claim/renew', summary: 'Extend the lease by 5 minutes, up to 30 minutes from the claim', tags: ['Online Orders'], security: [['sanctum' => []]],
        parameters: [new OA\Parameter(name: 'id', in: 'path', required: true, schema: new OA\Schema(type: 'string'))],
        responses: [new OA\Response(response: 200, description: 'Renewed'), new OA\Response(response: 409, description: 'claim_expired, claim_lost, claim_hold_limit or not_pending')])]
    public function renew(Request $request, string $id): JsonResponse
    {
        [$storeId] = $this->context($request);
        $order = $this->claims->renew($storeId, $id, $this->token($request));

        return response()->json([
            'claim_expires_at' => $order->claim_expires_at->toIso8601String(),
            'hold_ends_at' => $order->holdEndsAt()->toIso8601String(),
            'server_time' => now()->toIso8601String(),
        ]);
    }

    #[OA\Post(path: '/app/online-orders/{id}/claim/allocate', summary: 'Replace the devices held for this order under its live claim', tags: ['Online Orders'], security: [['sanctum' => []]],
        parameters: [new OA\Parameter(name: 'id', in: 'path', required: true, schema: new OA\Schema(type: 'string'))],
        responses: [new OA\Response(response: 200, description: 'inventory_unit_ids now held'), new OA\Response(response: 409, description: 'claim_expired, claim_lost, not_pending or unit_unavailable'), new OA\Response(response: 422, description: 'invalid_allocation')])]
    public function allocate(Request $request, string $id, \App\Services\OnlineOrders\UnitAllocationService $allocations): JsonResponse
    {
        [$storeId, $actor] = $this->context($request);
        $actor->gate('process_sales', 'allocate');
        $units = $request->validate([
            'units' => 'present|array|max:50',
            'units.*.online_order_item_id' => 'required|string',
            'units.*.inventory_unit_id' => 'required|string',
            'units.*.picked_by' => 'sometimes|in:scan,typed,list',
        ])['units'];

        return response()->json(['inventory_unit_ids' => $allocations->allocate($storeId, $id, $this->token($request), $units, $actor)]);
    }

    #[OA\Post(path: '/app/online-orders/{id}/claim/release', summary: 'Give the lease back; always 200', tags: ['Online Orders'], security: [['sanctum' => []]],
        parameters: [new OA\Parameter(name: 'id', in: 'path', required: true, schema: new OA\Schema(type: 'string'))],
        responses: [new OA\Response(response: 200, description: 'Released, or nothing to release')])]
    public function release(Request $request, string $id): JsonResponse
    {
        [$storeId, $actor] = $this->context($request);
        $this->claims->release($storeId, $id, $this->token($request), $actor);

        return response()->json(['released' => true]);
    }

    #[OA\Post(path: '/app/online-orders/{id}/complete', summary: 'Fulfil a claimed order with its sale snapshot', tags: ['Online Orders'], security: [['sanctum' => []]],
        parameters: [new OA\Parameter(name: 'id', in: 'path', required: true, schema: new OA\Schema(type: 'string'))],
        responses: [new OA\Response(response: 200, description: 'Fulfilled, or a replay of a fulfilment this token already committed'), new OA\Response(response: 409, description: 'not_pending, claim_lost or claim_expired'), new OA\Response(response: 422, description: 'invalid_snapshot')])]
    public function complete(Request $request, string $id, OnlineOrderCompletionService $completion): JsonResponse
    {
        [$storeId, $actor] = $this->context($request);
        $actor->gate('process_sales', 'complete');
        $validated = $request->validate(['payment_confirmed' => 'sometimes|boolean', 'snapshot' => 'required|array']);

        $result = $completion->complete($storeId, $id, $this->token($request), (bool) ($validated['payment_confirmed'] ?? false), $request->input('snapshot'), $actor);

        return response()->json([
            'order' => $this->presenter->present(collect([$result['order']]), false)[0],
            'snapshot' => $result['snapshot'],
            'replayed' => $result['replayed'],
        ]);
    }

    #[OA\Post(path: '/app/online-orders/{id}/cancel', summary: 'Cancel a pending order (void_refund_sales); refunds a paid one', tags: ['Online Orders'], security: [['sanctum' => []]],
        parameters: [new OA\Parameter(name: 'id', in: 'path', required: true, schema: new OA\Schema(type: 'string'))],
        responses: [new OA\Response(response: 200, description: 'Cancelled'), new OA\Response(response: 403, description: 'Missing void_refund_sales'), new OA\Response(response: 409, description: 'not_pending or claimed')])]
    public function cancel(Request $request, string $id, OnlineOrderTransitions $transitions): JsonResponse
    {
        [$storeId, $actor] = $this->context($request);
        $actor->authorize('void_refund_sales');

        [$order, $transitioned] = $transitions->commit($storeId, $id, ['status' => 'cancelled'], $actor, $request->input('claim_token'));
        if (! $transitioned) {
            return response()->json(['message' => "This order is already {$order->order_status}.", 'code' => 'not_pending', 'order_status' => $order->order_status], 409);
        }
        \App\Services\OnlineOrders\OnlineOrderAudit::log('ONLINE_ORDER_CANCELLED', $order, $actor);
        $transitions->afterCancel($order, $storeId);
        $transitions->markNotificationsRead($order);

        return response()->json(['order' => $this->presenter->present(collect([$order->refresh()]), false)[0]]);
    }

    #[OA\Get(path: '/app/online-orders/awaiting-sale', summary: 'Fulfilled orders whose sale has not reached the cloud, with snapshots', tags: ['Online Orders'], security: [['sanctum' => []]],
        responses: [new OA\Response(response: 200, description: 'orders')])]
    public function awaitingSale(Request $request, OnlineOrderRecoveryService $recovery): JsonResponse
    {
        [$storeId, $actor] = $this->context($request);
        $actor->gate('process_sales', 'awaiting_sale');

        return response()->json(['orders' => $recovery->awaitingSale($storeId)->values()]);
    }

    #[OA\Post(path: '/app/online-orders/{id}/recover', summary: 'Hand out an orphaned fulfilment snapshot (owner or manage_online_store)', tags: ['Online Orders'], security: [['sanctum' => []]],
        parameters: [new OA\Parameter(name: 'id', in: 'path', required: true, schema: new OA\Schema(type: 'string'))],
        responses: [new OA\Response(response: 200, description: 'snapshot'), new OA\Response(response: 403, description: 'Not owner or manager'), new OA\Response(response: 409, description: 'not_recoverable or already_recorded')])]
    public function recover(Request $request, string $id, OnlineOrderRecoveryService $recovery): JsonResponse
    {
        [$storeId, $actor] = $this->context($request);

        return response()->json($recovery->recover($storeId, $id, $actor));
    }

    #[OA\Post(path: '/app/online-orders/{id}/resume', summary: 'Hand the fulfilling till its own snapshot to finish an interrupted write', tags: ['Online Orders'], security: [['sanctum' => []]],
        parameters: [new OA\Parameter(name: 'id', in: 'path', required: true, schema: new OA\Schema(type: 'string'))],
        responses: [new OA\Response(response: 200, description: 'snapshot'), new OA\Response(response: 403, description: 'wrong_device')])]
    public function resume(Request $request, string $id, OnlineOrderRecoveryService $recovery): JsonResponse
    {
        [$storeId, $actor] = $this->context($request);

        return response()->json($recovery->resume($storeId, $id, $actor));
    }

    /** @return array{0: string, 1: OnlineOrderActor} */
    private function context(Request $request): array
    {
        $storeId = $this->resolveOrderStoreId($request);
        abort_if(! $storeId, 400, 'No store associated');

        return [$storeId, OnlineOrderActor::resolve($request, Store::findOrFail($storeId))];
    }

    private function token(Request $request): string
    {
        return (string) $request->validate(['claim_token' => 'required|string|max:64'])['claim_token'];
    }

    private function claimed(OnlineOrder $order): JsonResponse
    {
        $order->load(['items.product', 'serviceItems.service']);

        return response()->json([
            'claim_token' => $order->claim_token,
            'fulfilment_sale_id' => $order->fulfilment_sale_id,
            'claim_expires_at' => $order->claim_expires_at->toIso8601String(),
            'hold_ends_at' => $order->holdEndsAt()->toIso8601String(),
            'server_time' => now()->toIso8601String(),
            'order' => $this->presenter->present(collect([$order]), false)[0],
        ]);
    }
}
