<?php

namespace App\Http\Controllers\Api\Admin;

use App\Services\Catalog\CatalogExportService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\Rule;
use OpenApi\Attributes as OA;

class AdminCatalogExportController extends AdminCatalogBaseController
{
    private const DEFAULT_LIMIT = 500;

    public function __construct(private readonly CatalogExportService $exports) {}

    #[OA\Post(
        path: '/admin/catalog/export',
        summary: 'Export catalog variants as a streamed CSV or as JSON pages for a browser-built XLSX; prices and store names are opt-in',
        tags: ['Admin: Catalog'],
        security: [['sanctum' => []]],
        responses: [
            new OA\Response(response: 200, description: 'text/csv attachment, or {export_id, rows, next_after, total_estimate?}'),
            new OA\Response(response: 422, description: '{code: catalog_export_invalid|catalog_export_expired}'),
            new OA\Response(response: 429, description: 'Too many exports started'),
        ],
    )]
    public function store(Request $request)
    {
        $validator = Validator::make($request->all(), [
            'format' => ['required', Rule::in(['csv', 'json'])],
            'include_price_stats' => 'sometimes|boolean',
            'include_store_names' => 'sometimes|boolean',
            'filters' => 'sometimes|array',
            'filters.search' => 'nullable|string|max:100',
            'filters.missing' => ['nullable', Rule::in(['category', 'barcode', 'nafdac', 'details'])],
            'filters.status' => ['nullable', Rule::in(['active', 'archived', 'all'])],
            'filters.source' => ['nullable', Rule::in(['You', 'NAFDAC', 'Suggestions', 'Store'])],
            'after' => 'nullable|uuid|prohibited_if:format,csv',
            'export_id' => 'nullable|uuid|required_with:after|prohibited_if:format,csv',
            'limit' => 'nullable|integer|between:100,1000',
        ]);
        if ($validator->fails()) {
            return response()->json(['code' => 'catalog_export_invalid'], 422);
        }
        $data = $validator->validated();
        $filters = $data['filters'] ?? [];
        $search = trim((string) ($filters['search'] ?? ''));
        $options = [
            'include_price_stats' => (bool) ($data['include_price_stats'] ?? false),
            'include_store_names' => (bool) ($data['include_store_names'] ?? false),
            'filters' => [
                'search' => $search === '' ? null : $search,
                'missing' => $filters['missing'] ?? null,
                'status' => $filters['status'] ?? 'active',
                'source' => $filters['source'] ?? null,
            ],
        ];
        $actorId = $request->user()->id;

        return $this->catalogResponse('Catalog Export', function () use ($data, $options, $actorId) {
            if ($data['format'] === 'csv') {
                return $this->exports->csv($options, $actorId);
            }
            $page = $this->exports->json($options, $data['export_id'] ?? null, $data['after'] ?? null, (int) ($data['limit'] ?? self::DEFAULT_LIMIT), $actorId);

            return $page === null ? response()->json(['code' => 'catalog_export_expired'], 422) : response()->json($page);
        });
    }
}
