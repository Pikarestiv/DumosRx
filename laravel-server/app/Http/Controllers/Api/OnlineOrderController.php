<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Concerns\ResolvesOnlineOrderStore;
use App\Http\Controllers\Controller;
use App\Models\OnlineOrder;
use App\Services\OnlineOrders\OnlineOrderActor;
use App\Services\OnlineOrders\OnlineOrderColumns;
use App\Services\OnlineOrders\OnlineOrderPresenter;
use App\Services\OnlineOrders\OnlineOrderTransitions;
use Illuminate\Http\Request;
use OpenApi\Attributes as OA;

class OnlineOrderController extends Controller
{
    use ResolvesOnlineOrderStore;

    private const MAX_ORDERS_PER_PAGE = 50;

    #[OA\Get(
        path: '/app/online-orders',
        summary: 'List orders placed through the storefront for the caller\'s store',
        tags: ['Online Orders'],
        security: [['sanctum' => []]],
        parameters: [
            new OA\Parameter(name: 'status', in: 'query', required: false, description: 'Restrict to one order_status (the actionable set is `pending`).', schema: new OA\Schema(type: 'string', enum: ['pending', 'packed', 'fulfilled', 'cancelled'])),
        ],
        responses: [
            new OA\Response(response: 200, description: 'Most recent orders, newest first. `items` holds product lines only (with product); booked services are in `service_items` (with service), kept apart so a till that predates bookings never sees a line without a product.', content: new OA\JsonContent(properties: [
                new OA\Property(property: 'orders', type: 'array', items: new OA\Items(type: 'object')),
                new OA\Property(property: 'has_more', type: 'boolean', description: 'True when older orders exist beyond this page.'),
            ])),
            new OA\Response(response: 400, description: 'Caller has no associated store'),
            new OA\Response(response: 401, ref: '#/components/responses/Unauthorized'),
            new OA\Response(response: 422, ref: '#/components/responses/ValidationError'),
        ],
    )]
    public function index(Request $request)
    {
        $storeId = $this->resolveOrderStoreId($request);
        if (! $storeId) {
            return response()->json(['error' => 'No store associated'], 400);
        }

        $validated = $request->validate([
            'status' => 'sometimes|in:pending,packed,fulfilled,cancelled',
        ]);

        $orders = OnlineOrder::with(['items.product', 'serviceItems.service'])
            ->where('store_id', $storeId)
            ->when($validated['status'] ?? null, fn ($q, $status) => $q->where('order_status', $status))
            ->orderBy('created_at', 'desc')
            ->limit(self::MAX_ORDERS_PER_PAGE + 1)
            ->get();

        $hasMore = $orders->count() > self::MAX_ORDERS_PER_PAGE;
        $legacyCaller = ! filled($request->header('X-App-Version'));
        $presenter = app(OnlineOrderPresenter::class);

        $body = [
            'orders' => $presenter->present($orders->take(self::MAX_ORDERS_PER_PAGE), $legacyCaller),
            'has_more' => $hasMore,
        ];

        if (! $legacyCaller && OnlineOrderColumns::exist()) {
            $awaiting = OnlineOrder::where('store_id', $storeId)
                ->where('order_status', 'fulfilled')
                ->whereNull('sale_recorded_at')
                ->whereNotNull('fulfilled_at')
                ->orderBy('fulfilled_at')
                ->limit(self::MAX_ORDERS_PER_PAGE)
                ->get();
            $body['awaiting_sale'] = $presenter->present($awaiting, false);
            $body['server_time'] = now()->toIso8601String();
        }

        return response()->json($body);
    }

    #[OA\Post(
        path: '/app/online-orders/{id}/ready',
        summary: 'Tell the customer their storefront order is ready',
        description: 'Stamps ready_at once and emails the customer when they gave an address; calling it again changes nothing and sends nothing. Only a `pending` order can be marked ready. A ready order is no longer auto-cancelled for being unpaid.',
        tags: ['Online Orders'],
        security: [['sanctum' => []]],
        parameters: [new OA\Parameter(name: 'id', in: 'path', required: true, schema: new OA\Schema(type: 'string'))],
        responses: [
            new OA\Response(response: 200, description: 'Marked ready; `emailed` says whether a customer email was sent'),
            new OA\Response(response: 403, description: 'Missing process_sales'),
            new OA\Response(response: 404, ref: '#/components/responses/NotFound'),
            new OA\Response(response: 409, description: 'Order is no longer pending'),
        ],
    )]
    public function markReady(Request $request, $id, \App\Services\Storefront\StorefrontOrderNotifier $notifier)
    {
        $storeId = $this->resolveOrderStoreId($request);
        if (! $storeId) {
            return response()->json(['error' => 'No store associated'], 400);
        }

        $order = OnlineOrder::with('store')->where('store_id', $storeId)->findOrFail($id);
        OnlineOrderActor::resolve($request, $order->store)->authorize('process_sales');

        if ($order->order_status !== 'pending') {
            return response()->json(['message' => "This order is already {$order->order_status}.", 'order' => $order], 409);
        }

        $newlyReady = OnlineOrder::where('id', $order->id)->where('order_status', 'pending')->whereNull('ready_at')->update(['ready_at' => now()]) === 1;
        $order->refresh();

        if (! $newlyReady && $order->ready_at === null) {
            return response()->json(['message' => "This order is already {$order->order_status}.", 'order' => $order], 409);
        }

        return response()->json([
            'message' => 'Order marked ready',
            'order' => $order,
            'emailed' => $newlyReady && $notifier->ready($order, $order->store),
        ]);
    }

    #[OA\Post(
        path: '/app/online-orders/{id}/fulfill',
        summary: 'Mark a storefront order fulfilled or cancelled',
        description: 'Only a `pending` order can transition; anything else is a 409, so a retry after a partial client-side failure is safe. `payment_status` is only promoted to `paid` when the caller passes `payment_confirmed: true` (the POS does, at the moment staff hand goods over and take the money) - fulfilling alone is not treated as evidence of payment. Cancelling an already-paid order flags a refund for the store rather than silently discarding it. Clears any matching unread "online_order" notification for the caller.',
        tags: ['Online Orders'],
        security: [['sanctum' => []]],
        parameters: [new OA\Parameter(name: 'id', in: 'path', required: true, schema: new OA\Schema(type: 'string'))],
        requestBody: new OA\RequestBody(required: true, content: new OA\JsonContent(
            required: ['status'],
            properties: [
                new OA\Property(property: 'status', type: 'string', enum: ['fulfilled', 'cancelled']),
                new OA\Property(property: 'payment_confirmed', type: 'boolean', description: 'The caller asserts money was actually collected. Defaults to false; an already-`paid` order is unaffected either way.'),
            ],
        )),
        responses: [
            new OA\Response(response: 200, description: 'Updated', content: new OA\JsonContent(properties: [
                new OA\Property(property: 'message', type: 'string'),
                new OA\Property(property: 'order', type: 'object'),
            ])),
            new OA\Response(response: 400, description: 'Caller has no associated store'),
            new OA\Response(response: 401, ref: '#/components/responses/Unauthorized'),
            new OA\Response(response: 404, ref: '#/components/responses/NotFound'),
            new OA\Response(response: 409, description: 'Order is no longer pending, so it cannot transition again'),
            new OA\Response(response: 422, ref: '#/components/responses/ValidationError'),
        ],
    )]
    public function markFulfilled(Request $request, $id, OnlineOrderTransitions $transitions)
    {
        $storeId = $this->resolveOrderStoreId($request);
        if (! $storeId) {
            return response()->json(['error' => 'No store associated'], 400);
        }

        $order = OnlineOrder::with('store')->where('store_id', $storeId)->findOrFail($id);

        $validated = $request->validate([
            'status' => 'required|in:fulfilled,cancelled',
            'payment_confirmed' => 'sometimes|boolean',
        ]);

        $actor = OnlineOrderActor::resolve($request, $order->store);
        $actor->authorize($validated['status'] === 'cancelled' ? 'void_refund_sales' : 'process_sales');

        [$order, $transitioned] = $transitions->commit($storeId, $id, $validated, $actor);

        if (! $transitioned) {
            return response()->json([
                'message' => "This order is already {$order->order_status} and cannot be updated again.",
                'order' => $order,
            ], 409);
        }

        if ($validated['status'] === 'cancelled') {
            $transitions->afterCancel($order, $storeId);
        }

        $transitions->markNotificationsRead($order, $validated['status'] === 'fulfilled' ? null : $actor->user->id);

        return response()->json([
            'message' => 'Order updated successfully',
            'order' => $order,
        ]);
    }
}
