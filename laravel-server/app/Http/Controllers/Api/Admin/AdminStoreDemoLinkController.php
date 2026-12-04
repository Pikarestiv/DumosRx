<?php

namespace App\Http\Controllers\Api\Admin;

use App\Models\Store;
use App\Services\DemoLinkService;
use Illuminate\Http\Request;
use OpenApi\Attributes as OA;

class AdminStoreDemoLinkController extends AdminBaseController
{
    #[OA\Post(
        path: '/admin/stores/{id}/demo-link',
        summary: 'Get (or rotate) the permanent demo login link key for a demo store',
        description: "Lazily creates the store's demo_access_key and returns it; repeat calls return the same key unless regenerate is true. The admin panel builds {app}/demo#key=... from it, and anyone opening that link is signed in as the store owner via /auth/demo-link/consume. Only stores flagged is_demo qualify.",
        tags: ['Admin'],
        security: [['sanctum' => []]],
        parameters: [new OA\Parameter(name: 'id', in: 'path', description: 'Store ID', required: true, schema: new OA\Schema(type: 'string'))],
        requestBody: new OA\RequestBody(required: false, content: new OA\JsonContent(
            properties: [new OA\Property(property: 'regenerate', type: 'boolean', description: 'Rotate the key; the previous link stops working')],
        )),
        responses: [
            new OA\Response(response: 200, description: 'Key returned', content: new OA\JsonContent(
                properties: [new OA\Property(property: 'key', type: 'string')]
            )),
            new OA\Response(response: 403, ref: '#/components/responses/Forbidden', description: 'Missing the impersonate_store permission'),
            new OA\Response(response: 404, description: 'Store not found'),
            new OA\Response(response: 422, description: 'Store is not a demo store'),
        ],
    )]
    public function generate(Request $request, string $id, DemoLinkService $demoLinks)
    {
        $validated = $request->validate(['regenerate' => 'sometimes|boolean']);
        $store = Store::findOrFail($id);

        if (! $store->is_demo) {
            return response()->json(['message' => 'Demo links are only available for demo stores.'], 422);
        }

        $key = $demoLinks->issueKey($store, $request->user(), (bool) ($validated['regenerate'] ?? false));

        return response()->json(['key' => $key]);
    }
}
