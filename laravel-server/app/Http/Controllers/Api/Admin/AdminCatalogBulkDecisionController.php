<?php

namespace App\Http\Controllers\Api\Admin;

use App\Services\Catalog\CatalogBatchRevertService;
use App\Services\Catalog\CatalogBulkDecisionService;
use App\Services\Catalog\CatalogBulkException;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use OpenApi\Attributes as OA;

class AdminCatalogBulkDecisionController extends AdminCatalogBaseController
{
    public function __construct(
        private readonly CatalogBulkDecisionService $bulk,
        private readonly CatalogBatchRevertService $batches,
    ) {}

    #[OA\Post(path: '/admin/catalog/decisions/bulk', summary: 'Apply one decision to up to 50 named observations as one undoable batch', tags: ['Admin: Catalog'], security: [['sanctum' => []]], responses: [new OA\Response(response: 200, description: 'Batch result'), new OA\Response(response: 422, description: 'Invalid payload')])]
    public function store(Request $request)
    {
        $data = $request->validate([
            'action' => ['required', Rule::in(CatalogBulkDecisionService::ACTIONS)],
            'items' => 'required|array|min:1|max:'.CatalogBulkDecisionService::MAX_ITEMS,
            'items.*.store_id' => 'required|uuid',
            'items.*.store_product_id' => 'required|uuid',
            'variant_id' => 'nullable|uuid|prohibited_unless:action,confirm',
        ]);
        $items = array_map(fn (array $i) => ['store_id' => strtolower($i['store_id']), 'store_product_id' => strtolower($i['store_product_id'])], array_values($data['items']));

        return $this->guarded(fn () => response()->json($this->bulk->apply($data['action'], $items, $data['variant_id'] ?? null, $request->user()->id)));
    }

    #[OA\Delete(path: '/admin/catalog/decisions/batches/{batchId}', summary: 'Revert every decision of a bulk batch', tags: ['Admin: Catalog'], security: [['sanctum' => []]], responses: [new OA\Response(response: 200, description: 'Reverted batch'), new OA\Response(response: 404, description: 'Unknown batch'), new OA\Response(response: 422, description: 'Already reverted')])]
    public function destroy(Request $request, string $batchId)
    {
        return $this->guarded(fn () => response()->json($this->batches->revert($batchId, $request->user()->id)));
    }

    private function guarded(callable $callback)
    {
        return $this->catalogResponse('Catalog Bulk Decision', function () use ($callback) {
            try {
                return $callback();
            } catch (CatalogBulkException $e) {
                return response()->json(['message' => $e->getMessage(), 'code' => $e->errorCode], 422);
            }
        });
    }
}
