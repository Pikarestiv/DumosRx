<?php

namespace App\Http\Controllers\Api\Web;

use App\Http\Controllers\Controller;
use App\Services\OnlineOrders\OnlineOrderActor;
use App\Services\Web\BranchesTodayService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use OpenApi\Attributes as OA;

class BranchesTodayController extends Controller
{
    public function __construct(private BranchesTodayService $branchesToday) {}

    #[OA\Get(
        path: '/dashboard/branches-today',
        summary: "Today's sales count, gross sales and last sync for each branch the caller can open",
        tags: ['Dashboard'],
        security: [['sanctum' => []]],
        responses: [
            new OA\Response(response: 200, description: 'Branches today', content: new OA\JsonContent(type: 'object')),
            new OA\Response(response: 401, ref: '#/components/responses/Unauthorized'),
            new OA\Response(response: 403, description: 'The caller lacks view_reports'),
        ],
    )]
    public function index(Request $request): JsonResponse
    {
        if (! OnlineOrderActor::holds($request->user(), 'view_reports')) {
            return response()->json([
                'error' => 'Forbidden',
                'message' => 'You need permission to view reports to see other branches.',
            ], 403);
        }

        return response()->json($this->branchesToday->forUser($request->user()));
    }
}
