<?php

namespace App\Http\Controllers\Api\Admin;

use App\Services\Admin\AdminUserDetailService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use OpenApi\Attributes as OA;

class AdminUserDetailController extends AdminBaseController
{
    public function __construct(private AdminUserDetailService $details) {}

    #[OA\Get(
        path: '/admin/users/{id}',
        summary: 'One user for the Platform users panel',
        description: 'The GET /admin/users row for this user, plus: `stores` (every owned unarchived store, at most 50, oldest first) each with `plan_name`, `plan_ends_at`, `plan_is_trial` (from the status snapshot, null before its first refresh) and `staff_count`; `sign_in: {last_login_at, devices}` where devices counts unexpired sign-in tokens, not rotated till tokens or impersonation tokens; for platform-role users `looks_after_stores` (at most 50 unarchived, non-demo stores whose effective account manager is this user, by name, each `{id, name, location, status}`); and `permissions` (effective permissions) for super_admin callers only.',
        tags: ['Admin'],
        security: [['sanctum' => []]],
        parameters: [new OA\Parameter(name: 'id', in: 'path', required: true, schema: new OA\Schema(type: 'string'))],
        responses: [
            new OA\Response(response: 200, description: '{data: user}', content: new OA\JsonContent(type: 'object')),
            new OA\Response(response: 403, ref: '#/components/responses/Forbidden', description: 'Missing the view_platform_data permission'),
            new OA\Response(response: 404, description: 'No such user, or the user is deleted'),
        ],
    )]
    public function show(Request $request, string $id): JsonResponse
    {
        return response()->json(['data' => $this->details->show($id, $request->user())]);
    }
}
