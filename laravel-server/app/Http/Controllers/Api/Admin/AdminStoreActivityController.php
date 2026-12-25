<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Controller;
use App\Models\Store;
use App\Services\Admin\StoreActivity\StoreActivityFeed;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use OpenApi\Attributes as OA;

class AdminStoreActivityController extends Controller
{
    #[OA\Get(
        path: '/admin/stores/{id}/activity',
        summary: "A store's activity as one event per sale, count, delivery or sign-in, grouped by store-local day, 50 events a page; sale totals for super_admin only",
        tags: ['Admin'],
        security: [['sanctum' => []]],
        parameters: [
            new OA\Parameter(name: 'id', in: 'path', required: true, schema: new OA\Schema(type: 'string')),
            new OA\Parameter(name: 'kind', in: 'query', required: false, schema: new OA\Schema(type: 'string', enum: ['all', 'sales', 'stock', 'people'])),
            new OA\Parameter(name: 'cursor', in: 'query', required: false, description: 'next_cursor of the previous page; an unreadable one reads the first page', schema: new OA\Schema(type: 'string')),
        ],
        responses: [
            new OA\Response(response: 200, description: 'time_zone, store_today, currency, days [{date, events: [{id, type, kind, icon, title, detail, count, start_time, end_time, first_at, last_at, total?, total_raw?}]}], next_cursor, truncated (the read budget ran out before the page filled; next_cursor continues)', content: new OA\JsonContent(type: 'object')),
            new OA\Response(response: 403, ref: '#/components/responses/Forbidden', description: 'Without view_platform_data'),
            new OA\Response(response: 404, description: 'Unknown store'),
            new OA\Response(response: 422, description: 'Unknown kind'),
        ],
    )]
    public function index(Request $request, string $id, StoreActivityFeed $feed)
    {
        $validated = $request->validate([
            'kind' => ['nullable', 'string', Rule::in(StoreActivityFeed::KINDS)],
            'cursor' => ['nullable', 'string', 'max:200'],
        ]);
        $store = Store::withTrashed()->findOrFail($id);

        return response()->json($feed->page(
            $store,
            $validated['kind'] ?? 'all',
            $validated['cursor'] ?? null,
            (bool) $request->user()?->hasRole('super_admin'),
        ));
    }
}
