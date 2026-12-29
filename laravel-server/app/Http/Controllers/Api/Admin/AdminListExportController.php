<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Services\Admin\AdminStoreService;
use App\Services\Admin\AdminUserService;
use App\Services\Admin\Filters\StoreListFilters;
use App\Services\Admin\Filters\UserListFilters;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use OpenApi\Attributes as OA;

class AdminListExportController extends Controller
{
    public const PER_PAGE = 50;

    private const AUDITED_FILTERS = [
        'stores' => ['archived', 'demo', 'plan', 'status', 'sort', 'direction', 'tab', 'operating_status', 'manager'],
        'users' => ['account_type', 'role', 'store_id', 'sort', 'direction'],
    ];

    public function __construct(
        private readonly AdminStoreService $stores,
        private readonly AdminUserService $users,
    ) {}

    #[OA\Get(
        path: '/admin/stores/export',
        summary: 'One 50-row page of every store matching the list filters, for a browser-built CSV; page 1 is audited',
        tags: ['Admin'],
        security: [['sanctum' => []]],
        responses: [
            new OA\Response(response: 200, description: '{rows, meta: {current_page, last_page, total, per_page}}'),
            new OA\Response(response: 403, ref: '#/components/responses/Forbidden', description: 'Non-super_admin'),
        ],
    )]
    public function stores(Request $request): JsonResponse
    {
        $payload = $this->stores->getStores(StoreListFilters::fromRequest($request, true, self::PER_PAGE), withListMeta: false);

        return $this->respond($request, 'stores', $payload);
    }

    #[OA\Get(
        path: '/admin/users/export',
        summary: 'One 50-row page of every user matching the list filters, for a browser-built CSV; page 1 is audited',
        tags: ['Admin'],
        security: [['sanctum' => []]],
        responses: [
            new OA\Response(response: 200, description: '{rows, meta: {current_page, last_page, total, per_page}}'),
            new OA\Response(response: 403, ref: '#/components/responses/Forbidden', description: 'Non-super_admin'),
            new OA\Response(response: 422, ref: '#/components/responses/ValidationError'),
        ],
    )]
    public function users(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'account_type' => ['nullable', 'string', 'in:'.implode(',', AdminUserService::ACCOUNT_TYPES)],
            'store_id' => ['nullable', 'string'],
        ]);
        $payload = $this->users->getGlobalUsers(UserListFilters::fromRequest($request, $validated, self::PER_PAGE));

        return $this->respond($request, 'users', $payload);
    }

    private function respond(Request $request, string $list, array $payload): JsonResponse
    {
        if ($payload['meta']['current_page'] === 1) {
            ActivityLog::create([
                'user_id' => $request->user()->id,
                'action' => 'ADMIN_LIST_EXPORT',
                'description' => "Exported the {$list} list ({$payload['meta']['total']} rows)",
                'properties' => [
                    'list' => $list,
                    'filters' => $this->auditedFilters($request, self::AUDITED_FILTERS[$list]),
                    'total' => $payload['meta']['total'],
                ],
            ]);
        }

        return response()->json(['rows' => $payload['data'], 'meta' => $payload['meta']]);
    }

    private function auditedFilters(Request $request, array $keys): array
    {
        $filters = [];
        foreach ($keys as $key) {
            $value = $request->query($key);
            $filters[$key] = is_string($value) ? mb_substr($value, 0, 64) : null;
        }

        return [...$filters, 'search_used' => filled($request->query('search'))];
    }
}
