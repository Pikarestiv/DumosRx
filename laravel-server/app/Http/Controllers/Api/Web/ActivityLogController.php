<?php

namespace App\Http\Controllers\Api\Web;

use App\Http\Controllers\Concerns\ScopesToTenant;
use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\Store;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use OpenApi\Attributes as OA;

class ActivityLogController extends Controller
{
    use ScopesToTenant;

    /** Caps on the unauthenticated /logs/client-error payload, every field of
     * which reaches laravel.log. Rationale: AGENTS.md. */
    private const MAX_URL_LENGTH = 2048;

    private const MAX_MESSAGE_LENGTH = 2000;

    private const MAX_DETAILS_BYTES = 8192;

    #[OA\Get(
        path: '/logs',
        summary: "List the caller's store activity log (owner + all staff)",
        tags: ['Activity Logs'],
        security: [['sanctum' => []]],
        responses: [
            new OA\Response(response: 200, description: 'Paginated logs, with user eager-loaded, excluding client-error entries', content: new OA\JsonContent(type: 'object')),
            new OA\Response(response: 401, ref: '#/components/responses/Unauthorized'),
        ],
    )]
    public function index(Request $request)
    {
        // Was `$storeIds = Store::where('user_id', $admin->id)` using the
        // CALLER's own id - correct for a store owner, but 'manager' and
        // 'auditor' staff roles also hold the `view_reports` permission
        // this route requires (see RolesAndPermissionsSeeder), and a staff
        // user never owns a Store row. For them this returned zero stores,
        // so $staffIds fell through to just their own id and the endpoint
        // silently returned only the caller's own actions - not "the
        // store's activity log (owner + all staff)" this endpoint's own
        // doc comment promises. tenantOwnerId() resolves to the same owner
        // regardless of whether the caller is the owner or their staff.
        $ownerId = $this->tenantOwnerId($request);

        $storeIds = Store::where('user_id', $ownerId)->pluck('id');
        $staffIds = User::whereIn('store_id', $storeIds)->pluck('id');
        $staffIds->push($ownerId);

        $logs = ActivityLog::with('user')
            ->whereIn('user_id', $staffIds)
            ->where('action', '!=', 'CLIENT_API_ERROR')
            ->withoutAdminOnlyActions()
            ->latest()
            ->paginate(50);

        return response()->json($logs);
    }

    #[OA\Post(
        path: '/logs/client-error',
        summary: 'Log a client-side API/fetch failure',
        description: 'Public and deliberately unauthenticated so it can capture failures that happen before login (e.g. the system-config fetch on app boot). Logs to `laravel.log` always; also writes an `ActivityLog` row if a valid Sanctum token happens to be present.',
        tags: ['Activity Logs'],
        requestBody: new OA\RequestBody(required: true, content: new OA\JsonContent(
            required: ['method', 'url', 'message'],
            properties: [
                new OA\Property(property: 'method', type: 'string'),
                new OA\Property(property: 'url', type: 'string'),
                new OA\Property(property: 'status', nullable: true),
                new OA\Property(property: 'message', type: 'string'),
                new OA\Property(property: 'details', type: 'object', nullable: true),
            ],
        )),
        responses: [
            new OA\Response(response: 200, description: 'Logged', content: new OA\JsonContent(properties: [new OA\Property(property: 'status', type: 'string', example: 'logged')])),
            new OA\Response(response: 422, ref: '#/components/responses/ValidationError'),
        ],
    )]
    public function logClientError(Request $request)
    {
        // `max:` on an array counts elements, not bytes - hence the
        // byte-size rule on `details`, which is the unbounded one.
        $request->validate([
            'method' => 'required|string|max:16',
            'url' => 'required|string|max:'.self::MAX_URL_LENGTH,
            'status' => 'nullable',
            'message' => 'required|string|max:'.self::MAX_MESSAGE_LENGTH,
            'details' => ['nullable', 'array', new \App\Rules\EncodedSizeAtMost(self::MAX_DETAILS_BYTES)],
            'deviceId' => 'nullable|string|max:128',
        ]);

        // No auth middleware guards this route (it needs to capture failures
        // that happen before login, e.g. the system-config fetch on app boot),
        // so the caller may or may not be authenticated.
        $user = $request->user('sanctum');
        $userLabel = $user ? "{$user->id} ({$user->email})" : 'guest';
        $deviceId = $request->input('deviceId', 'unknown');

        // Log to laravel.log
        Log::error("Client API Error [User: {$userLabel}] [Device: {$deviceId}]: {$request->input('method')} {$request->input('url')} - Status: {$request->input('status')} - Message: {$request->input('message')}", [
            'details' => $request->input('details'),
            'device_id' => $deviceId,
            'ip' => $request->ip(),
            'user_agent' => $request->userAgent(),
        ]);

        // Log to ActivityLog table (requires a user; guest errors only go to laravel.log)
        if ($user) {
            ActivityLog::create([
                'user_id' => $user->id,
                'action' => 'CLIENT_API_ERROR',
                'description' => "Failed: {$request->input('method')} {$request->input('url')} ({$request->input('status')})",
                'ip_address' => $request->ip(),
                'user_agent' => $request->userAgent(),
                'properties' => [
                    'error_message' => $request->input('message'),
                    'details' => $request->input('details'),
                    'device_id' => $deviceId,
                ],
            ]);
        }

        return response()->json(['status' => 'logged']);
    }
}
