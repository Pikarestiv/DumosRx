<?php

namespace App\Http\Controllers\Api\Admin;

use App\Models\Store;
use App\Services\DemoLinkService;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use OpenApi\Attributes as OA;

class AdminStoreDemoLinkController extends AdminBaseController
{
    #[OA\Get(
        path: '/admin/stores/{id}/demo-link',
        summary: "Read a demo store's memorable slug without issuing a key",
        description: 'The slug is a working owner sign-in off production, so it is served only here and from the POST, both gated on impersonate_store, never in the store list or the activity log. Each successful read writes an ADMIN_DEMO_SLUG_VIEWED audit row without the slug.',
        tags: ['Admin'],
        security: [['sanctum' => []]],
        parameters: [new OA\Parameter(name: 'id', in: 'path', description: 'Store ID', required: true, schema: new OA\Schema(type: 'string'))],
        responses: [
            new OA\Response(response: 200, description: 'Slug returned', content: new OA\JsonContent(
                properties: [new OA\Property(property: 'slug', type: 'string', nullable: true)]
            )),
            new OA\Response(response: 403, ref: '#/components/responses/Forbidden', description: 'Missing the impersonate_store permission'),
            new OA\Response(response: 404, description: 'Store not found'),
            new OA\Response(response: 422, description: 'Store is not a demo store'),
        ],
    )]
    public function show(Request $request, string $id, DemoLinkService $demoLinks)
    {
        $store = Store::findOrFail($id);

        if (! $store->is_demo) {
            return response()->json(['message' => 'Demo links are only available for demo stores.'], 422);
        }

        return response()->json(['slug' => $demoLinks->viewSlug($store, $request->user())]);
    }

    #[OA\Post(
        path: '/admin/stores/{id}/demo-link',
        summary: 'Get (or rotate) the permanent demo login link key for a demo store, and optionally set its memorable slug',
        description: "Lazily creates the store's demo_access_key and returns it with the store's demo_slug; repeat calls return the same key unless regenerate is true, and regenerating never changes the slug. Passing slug sets it (null or empty clears it); a slug is refused with a 422 on production servers. The admin panel builds {app}/start#key=... or {app}/start/{slug} from it, and anyone opening that link is signed in as the store owner via /auth/demo-link/consume. Only stores flagged is_demo qualify.",
        tags: ['Admin'],
        security: [['sanctum' => []]],
        parameters: [new OA\Parameter(name: 'id', in: 'path', description: 'Store ID', required: true, schema: new OA\Schema(type: 'string'))],
        requestBody: new OA\RequestBody(required: false, content: new OA\JsonContent(
            properties: [
                new OA\Property(property: 'regenerate', type: 'boolean', description: 'Rotate the key; the previous link stops working'),
                new OA\Property(property: 'slug', type: 'string', nullable: true, description: 'Memorable slug: 3-40 lowercase letters, digits and single hyphens, unique; null clears it. Non-production only'),
            ],
        )),
        responses: [
            new OA\Response(response: 200, description: 'Key returned', content: new OA\JsonContent(
                properties: [
                    new OA\Property(property: 'key', type: 'string'),
                    new OA\Property(property: 'slug', type: 'string', nullable: true),
                ]
            )),
            new OA\Response(response: 403, ref: '#/components/responses/Forbidden', description: 'Missing the impersonate_store permission'),
            new OA\Response(response: 404, description: 'Store not found'),
            new OA\Response(response: 422, description: 'Store is not a demo store, invalid or taken slug, or slug sent to a production server'),
        ],
    )]
    public function generate(Request $request, string $id, DemoLinkService $demoLinks)
    {
        if ($request->exists('slug') && app()->isProduction()) {
            return response()->json(['message' => 'Memorable demo links are only available on non-production servers.'], 422);
        }

        $validated = $request->validate([
            'regenerate' => 'sometimes|boolean',
            'slug' => ['sometimes', 'nullable', 'string', 'min:3', 'max:40', 'regex:/^[a-z0-9]+(-[a-z0-9]+)*$/', Rule::unique('stores', 'demo_slug')->ignore($id)],
        ]);
        $store = Store::findOrFail($id);

        if (! $store->is_demo) {
            return response()->json(['message' => 'Demo links are only available for demo stores.'], 422);
        }

        if (array_key_exists('slug', $validated)) {
            $demoLinks->setSlug($store, $request->user(), $validated['slug']);
        }

        $key = $demoLinks->issueKey($store, $request->user(), (bool) ($validated['regenerate'] ?? false));

        return response()->json(['key' => $key, 'slug' => $store->demo_slug]);
    }

    #[OA\Post(
        path: '/admin/stores/{id}/onboarding-link',
        summary: 'Mint a one-time, short-lived sign-in link key for a real store',
        description: "Returns a fresh random key held in the cache for config('dumos.onboarding_link_ttl_minutes') (default 30) minutes. The admin panel builds {app}/start#key=... from it; the first POST /auth/demo-link/consume with the key signs the caller in as the store owner and burns it. Every call mints a new key. Demo stores are refused (use their permanent demo link), as are stores without an owner.",
        tags: ['Admin'],
        security: [['sanctum' => []]],
        parameters: [new OA\Parameter(name: 'id', in: 'path', description: 'Store ID', required: true, schema: new OA\Schema(type: 'string'))],
        responses: [
            new OA\Response(response: 200, description: 'Key returned', content: new OA\JsonContent(
                properties: [
                    new OA\Property(property: 'key', type: 'string'),
                    new OA\Property(property: 'expires_in', type: 'integer', description: 'Seconds until the key expires'),
                ]
            )),
            new OA\Response(response: 403, ref: '#/components/responses/Forbidden', description: 'Missing the impersonate_store permission'),
            new OA\Response(response: 404, description: 'Store not found'),
            new OA\Response(response: 422, description: 'Demo store, or store has no owner'),
        ],
    )]
    public function onboarding(Request $request, string $id, DemoLinkService $demoLinks)
    {
        $store = Store::findOrFail($id);

        if ($store->is_demo) {
            return response()->json(['message' => 'Demo stores use their permanent demo link instead.'], 422);
        }

        if (! $store->user) {
            return response()->json(['message' => 'This store has no owner to sign in as.'], 422);
        }

        return response()->json($demoLinks->issueOnboardingKey($store, $request->user()));
    }
}
