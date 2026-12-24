<?php

namespace App\Http\Controllers\Api\Admin;

use App\Exceptions\CatalogRunRefused;
use App\Models\Catalog\CatalogRun;
use App\Services\Catalog\CatalogRunService;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use OpenApi\Attributes as OA;

class AdminCatalogRunController extends AdminCatalogBaseController
{
    public function __construct(private readonly CatalogRunService $runs) {}

    #[OA\Get(path: '/admin/catalog/data', summary: 'Catalog counts, last run per action, the active run and the gates', tags: ['Admin: Catalog'], security: [['sanctum' => []]], responses: [new OA\Response(response: 200, description: 'Catalog data panel')])]
    public function data()
    {
        return $this->catalogResponse('Catalog Data', fn () => response()->json($this->runs->data()));
    }

    #[OA\Post(path: '/admin/catalog/runs', summary: 'Start (or return the active) catalog run and execute its first batch', tags: ['Admin: Catalog'], security: [['sanctum' => []]], responses: [new OA\Response(response: 200, description: 'Run'), new OA\Response(response: 422, description: 'Invalid action or refused by the gate')])]
    public function start(Request $request)
    {
        $data = $request->validate(['action' => ['required', 'string', Rule::in(CatalogRunService::ACTIONS)]]);

        return $this->catalogResponse('Catalog Run', function () use ($data, $request) {
            try {
                return response()->json($this->runs->start($data['action'], $request->user()->id)->toPanel());
            } catch (CatalogRunRefused $e) {
                return response()->json(['message' => $e->getMessage(), 'error_code' => $e->errorCode], 422);
            }
        });
    }

    #[OA\Post(path: '/admin/catalog/runs/{id}/step', summary: 'Execute the next batch of a catalog run', tags: ['Admin: Catalog'], security: [['sanctum' => []]], responses: [new OA\Response(response: 200, description: 'Run'), new OA\Response(response: 404, description: 'Unknown run')])]
    public function step(string $id)
    {
        return $this->catalogResponse('Catalog Run Step', fn () => response()->json($this->runs->step(CatalogRun::findOrFail($id))->toPanel()));
    }
}
