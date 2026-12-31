<?php

namespace App\Http\Controllers\Api\Admin;

use App\Services\Catalog\CatalogDecisionService;
use App\Services\Catalog\CatalogRecentDecisions;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use OpenApi\Attributes as OA;

class AdminCatalogDecisionController extends AdminCatalogBaseController
{
    public function __construct(private readonly CatalogDecisionService $decisions, private readonly CatalogRecentDecisions $recent) {}

    #[OA\Post(path: '/admin/catalog/decisions', summary: 'Record a same, different or ignore decision', tags: ['Admin: Catalog'], security: [['sanctum' => []]], responses: [new OA\Response(response: 201, description: 'Recorded decision'), new OA\Response(response: 422, description: 'Invalid payload')])]
    public function store(Request $request)
    {
        $data = $request->validate($this->rules((string) $request->input('type')));
        $actor = $request->user()->id;

        return $this->catalogResponse('Catalog Decision', fn () => response()->json(match ($data['type']) {
            'same' => $this->decisions->same($data['observation'], $data['variant_id'], $actor),
            'different' => $this->decisions->different($data['a']['observation'], $data['b'], $actor),
            default => $this->decisions->ignore($data['observation'], $actor),
        }, 201));
    }

    #[OA\Delete(path: '/admin/catalog/decisions/{id}', summary: 'Revert a catalog decision', tags: ['Admin: Catalog'], security: [['sanctum' => []]], responses: [new OA\Response(response: 200, description: 'Reverted decision'), new OA\Response(response: 422, description: 'Revert rejected')])]
    public function destroy(Request $request, string $id)
    {
        return $this->catalogResponse('Catalog Revert', fn () => response()->json($this->decisions->revert($id, $request->user()->id)));
    }

    #[OA\Get(path: '/admin/catalog/decisions/recent', summary: 'Recent catalog decisions, one entry per bulk batch (10, 25 or 50 per page, default 25)', tags: ['Admin: Catalog'], security: [['sanctum' => []]], parameters: [new OA\Parameter(name: 'page', in: 'query', schema: new OA\Schema(type: 'integer', default: 1)), new OA\Parameter(name: 'per_page', in: 'query', schema: new OA\Schema(type: 'integer', enum: [10, 25, 50], default: 25))], responses: [new OA\Response(response: 200, description: 'Paginated grouped decisions'), new OA\Response(response: 422, description: 'Invalid paging')])]
    public function recent(Request $request)
    {
        $data = $request->validate(['page' => 'nullable|integer|min:1', 'per_page' => ['nullable', 'integer', Rule::in([10, 25, 50])]]);

        return $this->catalogResponse('Catalog Recent Decisions', fn () => response()->json($this->recent->paginate((int) ($data['page'] ?? 1), (int) ($data['per_page'] ?? 25))));
    }

    private function rules(string $type): array
    {
        $observation = fn (string $path) => [
            "{$path}" => 'required|array',
            "{$path}.store_id" => 'required|uuid',
            "{$path}.store_product_id" => 'required|uuid',
        ];
        $base = ['type' => ['required', Rule::in(['same', 'different', 'ignore'])]];

        return match ($type) {
            'same' => $base + $observation('observation') + ['variant_id' => 'required|uuid'],
            'ignore' => $base + $observation('observation'),
            'different' => $base + $observation('a.observation') + ['a' => 'required|array', 'b' => 'required|array'] + $this->differentB(),
            default => $base,
        };
    }

    private function differentB(): array
    {
        return [
            'b.variant_id' => 'required_without:b.observation|uuid',
            'b.observation' => 'required_without:b.variant_id|array',
            'b.observation.store_id' => 'required_with:b.observation|uuid',
            'b.observation.store_product_id' => 'required_with:b.observation|uuid',
        ];
    }
}
