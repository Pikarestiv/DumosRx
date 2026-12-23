<?php

namespace App\Http\Controllers\Api\Admin;

use App\Services\Catalog\CatalogDecisionService;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use OpenApi\Attributes as OA;

class AdminCatalogDecisionController extends AdminCatalogBaseController
{
    public function __construct(private readonly CatalogDecisionService $decisions) {}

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

    private function rules(string $type): array
    {
        $observation = fn (string $path) => [
            "{$path}" => 'required|array',
            "{$path}.store_id" => 'required|string',
            "{$path}.store_product_id" => 'required|string',
        ];
        $base = ['type' => ['required', Rule::in(['same', 'different', 'ignore'])]];

        return match ($type) {
            'same' => $base + $observation('observation') + ['variant_id' => 'required|string'],
            'ignore' => $base + $observation('observation'),
            'different' => $base + $observation('a.observation') + ['a' => 'required|array', 'b' => 'required|array'] + $this->differentB(),
            default => $base,
        };
    }

    private function differentB(): array
    {
        return [
            'b.variant_id' => 'required_without:b.observation|string',
            'b.observation' => 'required_without:b.variant_id|array',
            'b.observation.store_id' => 'required_with:b.observation|string',
            'b.observation.store_product_id' => 'required_with:b.observation|string',
        ];
    }
}
