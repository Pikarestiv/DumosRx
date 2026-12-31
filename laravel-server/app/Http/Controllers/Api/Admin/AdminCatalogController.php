<?php

namespace App\Http\Controllers\Api\Admin;

use App\Services\Catalog\CatalogDecisionService;
use App\Services\Catalog\CatalogQueryService;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use OpenApi\Attributes as OA;

class AdminCatalogController extends AdminCatalogBaseController
{
    private const PAGE_SIZES = [10, 25, 50];

    private const FAMILY_FIELDS = ['brand' => 255, 'generic_name' => 255, 'strength' => 255, 'dosage_form' => 255, 'category' => 100, 'manufacturer' => 255];

    private const VARIANT_FIELDS = ['pack_size' => 255, 'barcode' => 255, 'nafdac_number' => 255];

    public function __construct(
        private readonly CatalogQueryService $queries,
        private readonly CatalogDecisionService $decisions,
    ) {}

    #[OA\Get(
        path: '/admin/catalog',
        summary: 'Paginated global catalog families (10, 25 or 50 per page, default 50)',
        tags: ['Admin: Catalog'],
        security: [['sanctum' => []]],
        parameters: [
            new OA\Parameter(name: 'search', in: 'query', schema: new OA\Schema(type: 'string')),
            new OA\Parameter(name: 'missing', in: 'query', schema: new OA\Schema(type: 'string', enum: ['category', 'barcode', 'nafdac', 'details'])),
            new OA\Parameter(name: 'status', in: 'query', schema: new OA\Schema(type: 'string', enum: ['active', 'archived', 'all'])),
            new OA\Parameter(name: 'source', in: 'query', schema: new OA\Schema(type: 'string', enum: ['You', 'NAFDAC', 'Suggestions', 'Store'])),
            new OA\Parameter(name: 'page', in: 'query', schema: new OA\Schema(type: 'integer', default: 1)),
            new OA\Parameter(name: 'per_page', in: 'query', schema: new OA\Schema(type: 'integer', enum: [10, 25, 50], default: 50)),
        ],
        responses: [
            new OA\Response(response: 200, description: 'Paginated catalog families'),
            new OA\Response(response: 403, ref: '#/components/responses/Forbidden', description: 'Non-super_admin'),
        ],
    )]
    public function index(Request $request)
    {
        $filters = $request->validate([
            'search' => 'nullable|string|max:100',
            'missing' => ['nullable', Rule::in(['category', 'barcode', 'nafdac', 'details'])],
            'status' => ['nullable', Rule::in(['active', 'archived', 'all'])],
            'source' => ['nullable', Rule::in(['You', 'NAFDAC', 'Suggestions', 'Store'])],
            'page' => 'nullable|integer|min:1',
            'per_page' => ['nullable', 'integer', Rule::in(self::PAGE_SIZES)],
        ]);

        return $this->catalogResponse('Catalog List', fn () => response()->json(
            $this->queries->list(array_filter($filters, fn ($v) => $v !== null), (int) ($filters['page'] ?? 1), (int) ($filters['per_page'] ?? CatalogQueryService::PAGE_SIZE))
        ));
    }

    #[OA\Get(path: '/admin/catalog/missing-counts', summary: 'Cached counts of families missing data', tags: ['Admin: Catalog'], security: [['sanctum' => []]], responses: [new OA\Response(response: 200, description: 'category, barcode, nafdac, details counts')])]
    public function missingCounts()
    {
        return $this->catalogResponse('Catalog Missing Counts', fn () => response()->json($this->queries->missingCounts()));
    }

    #[OA\Get(path: '/admin/catalog/families/{id}', summary: 'Catalog family detail', tags: ['Admin: Catalog'], security: [['sanctum' => []]], responses: [new OA\Response(response: 200, description: 'Family with variants, field provenance and store differences'), new OA\Response(response: 404, description: 'Unknown family')])]
    public function show(string $id)
    {
        return $this->catalogResponse('Catalog Detail', fn () => response()->json($this->queries->detail($id)));
    }

    #[OA\Get(path: '/admin/catalog/possible-matches', summary: 'Observations needing review (10, 25 or 50 per page, default 50) with counts', tags: ['Admin: Catalog'], security: [['sanctum' => []]], parameters: [new OA\Parameter(name: 'page', in: 'query', schema: new OA\Schema(type: 'integer', default: 1)), new OA\Parameter(name: 'per_page', in: 'query', schema: new OA\Schema(type: 'integer', enum: [10, 25, 50], default: 50))], responses: [new OA\Response(response: 200, description: 'Paginated possible matches plus counts')])]
    public function possibleMatches(Request $request)
    {
        $data = $request->validate(['page' => 'nullable|integer|min:1', 'per_page' => ['nullable', 'integer', Rule::in(self::PAGE_SIZES)]]);

        return $this->catalogResponse('Catalog Possible Matches', fn () => response()->json([
            'matches' => $this->queries->possibleMatches((int) ($data['page'] ?? 1), (int) ($data['per_page'] ?? CatalogQueryService::PAGE_SIZE)),
            'counts' => $this->queries->possibleMatchCounts(),
        ]));
    }

    #[OA\Patch(path: '/admin/catalog/families/{id}', summary: 'Override a family field', tags: ['Admin: Catalog'], security: [['sanctum' => []]], responses: [new OA\Response(response: 200, description: 'Recorded decision'), new OA\Response(response: 422, description: 'Invalid field or value')])]
    public function overrideFamily(Request $request, string $id)
    {
        return $this->override($request, 'family', $id, self::FAMILY_FIELDS);
    }

    #[OA\Patch(path: '/admin/catalog/variants/{id}', summary: 'Override a variant field', tags: ['Admin: Catalog'], security: [['sanctum' => []]], responses: [new OA\Response(response: 200, description: 'Recorded decision'), new OA\Response(response: 422, description: 'Invalid field or value')])]
    public function overrideVariant(Request $request, string $id)
    {
        return $this->override($request, 'variant', $id, self::VARIANT_FIELDS);
    }

    #[OA\Post(path: '/admin/catalog/families/{id}/archive', summary: 'Archive a catalog family', tags: ['Admin: Catalog'], security: [['sanctum' => []]], responses: [new OA\Response(response: 201, description: 'Recorded decision')])]
    public function archiveFamily(Request $request, string $id)
    {
        return $this->catalogResponse('Catalog Archive', fn () => response()->json($this->decisions->archive('family', $id, $request->user()->id), 201));
    }

    #[OA\Post(path: '/admin/catalog/variants/{id}/archive', summary: 'Archive a catalog variant', tags: ['Admin: Catalog'], security: [['sanctum' => []]], responses: [new OA\Response(response: 201, description: 'Recorded decision')])]
    public function archiveVariant(Request $request, string $id)
    {
        return $this->catalogResponse('Catalog Archive', fn () => response()->json($this->decisions->archive('variant', $id, $request->user()->id), 201));
    }

    #[OA\Post(path: '/admin/catalog/families/merge', summary: 'Merge one family into another', tags: ['Admin: Catalog'], security: [['sanctum' => []]], responses: [new OA\Response(response: 201, description: 'Recorded decision'), new OA\Response(response: 422, description: 'Merge rejected')])]
    public function mergeFamilies(Request $request)
    {
        $data = $this->mergeIds($request);

        return $this->catalogResponse('Catalog Merge', fn () => response()->json($this->decisions->mergeFamilies($data['absorbed_id'], $data['survivor_id'], $request->user()->id), 201));
    }

    #[OA\Post(path: '/admin/catalog/variants/merge', summary: 'Merge one variant into another', tags: ['Admin: Catalog'], security: [['sanctum' => []]], responses: [new OA\Response(response: 201, description: 'Recorded decision'), new OA\Response(response: 422, description: 'Merge rejected')])]
    public function mergeVariants(Request $request)
    {
        $data = $this->mergeIds($request);

        return $this->catalogResponse('Catalog Merge', fn () => response()->json($this->decisions->mergeVariants($data['absorbed_id'], $data['survivor_id'], $request->user()->id), 201));
    }

    private function override(Request $request, string $ownerType, string $id, array $fields)
    {
        $field = $request->validate(['field' => ['required', 'string', Rule::in(array_keys($fields))]])['field'];
        $value = $request->validate(['value' => 'required|string|max:'.$fields[$field]])['value'];

        return $this->catalogResponse('Catalog Override', fn () => response()->json(
            $this->decisions->override($ownerType, $id, $field, $value, $request->user()->id)
        ));
    }

    private function mergeIds(Request $request): array
    {
        return $request->validate(['absorbed_id' => 'required|uuid', 'survivor_id' => 'required|uuid']);
    }
}
