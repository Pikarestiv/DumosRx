<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Concerns\ResolvesOnlineOrderStore;
use App\Http\Controllers\Controller;
use App\Models\Store;
use App\Services\OnlineOrders\OnlineOrderActor;
use App\Services\Units\UnitConflictService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use OpenApi\Attributes as OA;

/** Server-side device reads and the two server decisions on conflicts (device-tracking design 7.5, 7.6). */
class InventoryUnitController extends Controller
{
    use ResolvesOnlineOrderStore;

    public function __construct(private readonly UnitConflictService $conflicts) {}

    #[OA\Get(path: '/app/inventory-units/conflicts', summary: "Open device conflicts and sold-twice incidents across the caller's business", tags: ['Devices'], security: [['sanctum' => []]],
        responses: [new OA\Response(response: 200, description: 'conflicts (max 50)')])]
    public function conflicts(Request $request): JsonResponse
    {
        $actor = $this->actor($request);

        return response()->json(['conflicts' => $this->conflicts->openConflicts($actor->store->user_id)]);
    }

    #[OA\Get(path: '/app/inventory-units/lookup', summary: 'Live registrations of an IMEI or serial at the business\'s other branches', tags: ['Devices'], security: [['sanctum' => []]],
        parameters: [new OA\Parameter(name: 'value', in: 'query', required: true, schema: new OA\Schema(type: 'string'))],
        responses: [new OA\Response(response: 200, description: 'units')])]
    public function lookup(Request $request): JsonResponse
    {
        $actor = $this->actor($request);
        $value = (string) $request->validate(['value' => 'required|string|max:100'])['value'];

        return response()->json(['units' => $this->conflicts->lookup($actor->store->user_id, $value, $actor->store->id)]);
    }

    #[OA\Post(path: '/app/inventory-units/conflicts/{id}/resolve', summary: 'Record a serial conflict as two different devices (adjust_stock_counts)', tags: ['Devices'], security: [['sanctum' => []]],
        parameters: [new OA\Parameter(name: 'id', in: 'path', required: true, schema: new OA\Schema(type: 'string'))],
        responses: [new OA\Response(response: 200, description: 'Resolved'), new OA\Response(response: 403, description: 'Missing adjust_stock_counts'), new OA\Response(response: 422, description: 'IMEI conflicts need the override')])]
    public function resolve(Request $request, string $id): JsonResponse
    {
        $note = (string) $request->validate(['note' => 'required|string|min:3|max:500'])['note'];

        return response()->json(['conflict' => $this->conflicts->resolveDistinct($id, $this->actor($request), $note)]);
    }

    #[OA\Post(path: '/app/inventory-units/conflicts/{id}/override', summary: 'Owner-only audited IMEI exception: two devices share one IMEI', tags: ['Devices'], security: [['sanctum' => []]],
        parameters: [new OA\Parameter(name: 'id', in: 'path', required: true, schema: new OA\Schema(type: 'string'))],
        responses: [new OA\Response(response: 200, description: 'Recorded'), new OA\Response(response: 403, description: 'Not the owner'), new OA\Response(response: 422, description: 'Reason under 20 characters')])]
    public function override(Request $request, string $id): JsonResponse
    {
        $reason = (string) $request->validate(['reason' => 'required|string|max:1000'])['reason'];

        return response()->json(['conflict' => $this->conflicts->overrideImei($id, $this->actor($request), $reason)]);
    }

    #[OA\Post(path: '/app/inventory-units/conflicts/{id}/acknowledge', summary: 'Close a reserved-device-sold-at-the-till incident with a note', tags: ['Devices'], security: [['sanctum' => []]],
        parameters: [new OA\Parameter(name: 'id', in: 'path', required: true, schema: new OA\Schema(type: 'string'))],
        responses: [new OA\Response(response: 200, description: 'Resolved'), new OA\Response(response: 403, description: 'Not a manager')])]
    public function acknowledge(Request $request, string $id): JsonResponse
    {
        $note = (string) $request->validate(['note' => 'required|string|min:3|max:500'])['note'];

        return response()->json(['conflict' => $this->conflicts->acknowledgeReservation($id, $this->actor($request), $note)]);
    }

    private function actor(Request $request): OnlineOrderActor
    {
        $storeId = $this->resolveOrderStoreId($request);
        abort_if(! $storeId, 400, 'No store associated');

        return OnlineOrderActor::resolve($request, Store::findOrFail($storeId));
    }
}
