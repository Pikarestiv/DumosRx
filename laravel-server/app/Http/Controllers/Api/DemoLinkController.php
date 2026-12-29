<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\DemoLinkService;
use Illuminate\Http\Request;
use OpenApi\Attributes as OA;

class DemoLinkController extends Controller
{
    #[OA\Post(
        path: '/auth/demo-link/consume',
        summary: "Sign in as a store's owner with a permanent demo link key or a one-time onboarding link key",
        description: "Public. A demo key is reusable; a one-time onboarding key (POST /admin/stores/{id}/onboarding-link) is pulled from the cache on first use and expires after its TTL. Each successful call mints a fresh owner till token stamped with the caller's X-Device-Id, like /app/relink-code/consume. Returns the /auth/handoff/consume shape plus store_id so the app can restore that store onto a fresh browser. Send key, or slug for a demo store's memorable link (non-production servers only, 10 requests a minute per IP). Unknown, expired and already-used keys, unknown slugs, any slug in production, stores no longer flagged is_demo, and stores without an owner all return the same 404.",
        tags: ['Auth'],
        requestBody: new OA\RequestBody(required: true, content: new OA\JsonContent(
            properties: [
                new OA\Property(property: 'key', type: 'string'),
                new OA\Property(property: 'slug', type: 'string', description: 'Memorable demo slug instead of key; honoured only off production'),
            ],
        )),
        responses: [
            new OA\Response(response: 200, description: 'Signed in', content: new OA\JsonContent(
                properties: [
                    new OA\Property(property: 'token', type: 'string'),
                    new OA\Property(property: 'user', type: 'object'),
                    new OA\Property(property: 'store_id', type: 'string'),
                ]
            )),
            new OA\Response(response: 404, description: 'Link not valid'),
            new OA\Response(response: 422, description: 'Missing key and slug'),
        ],
    )]
    public function consume(Request $request, DemoLinkService $demoLinks)
    {
        $validated = $this->validateCredential($request);
        $device = [
            'id' => $request->header('X-Device-Id'),
            'ip' => $request->ip(),
            'user_agent' => $request->userAgent(),
        ];

        $session = isset($validated['key'])
            ? $demoLinks->consume($validated['key'], $device)
            : $demoLinks->consumeSlug($validated['slug'], $device);

        if (! $session) {
            return response()->json(['error' => 'This link is no longer valid or has already been used.'], 404);
        }

        return response()->json($session);
    }

    #[OA\Post(
        path: '/auth/demo-link/peek',
        summary: 'Name the store a sign-in link key belongs to without using the key',
        description: 'Public and read-only: resolves a demo key or a one-time onboarding key to its store so the app can ask before replacing another store on the browser. A one-time key stays in the cache and remains usable. Unknown, expired and already-used keys, and stores without an owner, all return the same 404 as consume.',
        tags: ['Auth'],
        requestBody: new OA\RequestBody(required: true, content: new OA\JsonContent(
            properties: [
                new OA\Property(property: 'key', type: 'string'),
                new OA\Property(property: 'slug', type: 'string', description: 'Memorable demo slug instead of key; honoured only off production'),
            ],
        )),
        responses: [
            new OA\Response(response: 200, description: 'Store found', content: new OA\JsonContent(
                properties: [
                    new OA\Property(property: 'store_id', type: 'string'),
                    new OA\Property(property: 'store_name', type: 'string'),
                ]
            )),
            new OA\Response(response: 404, description: 'Link not valid'),
            new OA\Response(response: 422, description: 'Missing key and slug'),
        ],
    )]
    public function peek(Request $request, DemoLinkService $demoLinks)
    {
        $validated = $this->validateCredential($request);

        $store = isset($validated['key']) ? $demoLinks->peek($validated['key']) : $demoLinks->peekSlug($validated['slug']);

        if (! $store) {
            return response()->json(['error' => 'This link is no longer valid or has already been used.'], 404);
        }

        return response()->json($store);
    }

    /** @return array{key?: string, slug?: string} */
    private function validateCredential(Request $request): array
    {
        return $request->validate([
            'key' => 'required_without:slug|string|max:64',
            'slug' => 'required_without:key|string|max:64',
        ]);
    }
}
