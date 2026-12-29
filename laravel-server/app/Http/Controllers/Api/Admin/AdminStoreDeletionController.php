<?php

namespace App\Http\Controllers\Api\Admin;

use App\Exceptions\StoreActionBlockedException;
use App\Models\Store;
use App\Services\Admin\AdminStoreDeletionService;
use App\Services\Admin\StorePurgePreview;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;
use OpenApi\Attributes as OA;

/** Archive, restore, purge preview and purge. Rules and the confirmation: docs/ADMIN_STORE_LIFECYCLE.md. */
class AdminStoreDeletionController extends AdminBaseController
{
    public const LEGACY_PURGE_CONFIRMATION = 'DumosRx';

    public function __construct(
        private AdminStoreDeletionService $deletionService,
        private StorePurgePreview $purgePreview,
    ) {}

    #[OA\Delete(
        path: '/admin/stores/{id}',
        summary: 'Archive (soft delete) a store',
        description: 'Sets stores.deleted_at. No data is removed; the store drops out of every normal listing until it is restored.',
        tags: ['Admin'],
        security: [['sanctum' => []]],
        parameters: [new OA\Parameter(name: 'id', in: 'path', required: true, schema: new OA\Schema(type: 'string'))],
        responses: [
            new OA\Response(response: 200, description: 'Archived', content: new OA\JsonContent(ref: '#/components/schemas/MessageOnly')),
            new OA\Response(response: 403, ref: '#/components/responses/Forbidden', description: 'Non-super_admin'),
            new OA\Response(response: 404, description: 'Store not found or already archived'),
        ],
    )]
    public function archiveStore(Request $request, string $id)
    {
        $validated = $request->validate([
            'reason' => 'nullable|string|max:1000',
        ]);

        return $this->withErrorResponse('Archive Store', 'Failed to archive store', function () use ($request, $id, $validated) {
            $store = $this->deletionService->archiveStore($id, $validated['reason'] ?? null, $request->user());

            if (! $store) {
                return response()->json(['error' => 'Store not found or already archived'], 404);
            }

            return response()->json(['message' => 'Store archived successfully']);
        });
    }

    #[OA\Post(
        path: '/admin/stores/{id}/restore',
        summary: 'Restore an archived store',
        tags: ['Admin'],
        security: [['sanctum' => []]],
        parameters: [new OA\Parameter(name: 'id', in: 'path', required: true, schema: new OA\Schema(type: 'string'))],
        responses: [
            new OA\Response(response: 200, description: 'Restored. `was_suspended` reports whether the store comes back still suspended, with `suspension_reason` and an admin-facing `warning` when it does.', content: new OA\JsonContent(
                properties: [
                    new OA\Property(property: 'message', type: 'string'),
                    new OA\Property(property: 'was_suspended', type: 'boolean'),
                    new OA\Property(property: 'suspension_reason', type: 'string', nullable: true),
                    new OA\Property(property: 'warning', type: 'string', nullable: true),
                ],
            )),
            new OA\Response(response: 403, ref: '#/components/responses/Forbidden', description: 'Non-super_admin'),
            new OA\Response(response: 404, description: 'No archived store with this id'),
        ],
    )]
    public function restoreStore(Request $request, string $id)
    {
        return $this->withErrorResponse('Restore Store', 'Failed to restore store', function () use ($request, $id) {
            try {
                $store = $this->deletionService->restoreStore($id, $request->user());
            } catch (StoreActionBlockedException $e) {
                return response()->json(['error' => $e->getMessage()], 422);
            }

            if (! $store) {
                return response()->json(['error' => 'No archived store with this id'], 404);
            }

            return response()->json([
                'message' => 'Store restored successfully',
                ...$this->deletionService->restoreWarnings($store),
            ]);
        });
    }

    #[OA\Get(
        path: '/admin/stores/{id}/purge-preview',
        summary: 'Counts of what a permanent delete would remove',
        description: 'Read-only. Sales exclude voided ones (voided_sales_count holds them); unsent_changes come from each device\'s last queue report; blocked_reason names why the purge would be refused, else null.',
        tags: ['Admin'],
        security: [['sanctum' => []]],
        parameters: [new OA\Parameter(name: 'id', in: 'path', required: true, schema: new OA\Schema(type: 'string'))],
        responses: [
            new OA\Response(response: 200, description: 'Preview', content: new OA\JsonContent(type: 'object')),
            new OA\Response(response: 403, ref: '#/components/responses/Forbidden', description: 'Non-super_admin'),
            new OA\Response(response: 404, description: 'Store not found'),
        ],
    )]
    public function purgePreview(Request $request, string $id)
    {
        $preview = $this->purgePreview->forStore($id, $request->user());

        return $preview === null
            ? response()->json(['error' => 'Store not found'], 404)
            : response()->json($preview);
    }

    #[OA\Delete(
        path: '/admin/stores/{id}/purge',
        summary: 'Permanently delete a store and every record scoped to it',
        description: 'Irreversible. `confirmation` must be the store name (trimmed, any case). The legacy literal "DumosRx" is accepted for one release.',
        tags: ['Admin'],
        security: [['sanctum' => []]],
        parameters: [new OA\Parameter(name: 'id', in: 'path', required: true, schema: new OA\Schema(type: 'string'))],
        requestBody: new OA\RequestBody(required: true, content: new OA\JsonContent(
            required: ['confirmation'],
            properties: [new OA\Property(property: 'confirmation', type: 'string', example: 'Zobia Pharmacy')],
        )),
        responses: [
            new OA\Response(response: 200, description: 'Purged', content: new OA\JsonContent(type: 'object')),
            new OA\Response(response: 403, ref: '#/components/responses/Forbidden', description: 'Non-super_admin'),
            new OA\Response(response: 404, description: 'Store not found'),
            new OA\Response(response: 422, ref: '#/components/responses/ValidationError', description: 'Confirmation phrase missing or wrong'),
        ],
    )]
    public function purgeStore(Request $request, string $id)
    {
        $typed = (string) $request->validate(['confirmation' => 'required|string|max:255'])['confirmation'];
        $storeName = Store::withTrashed()->whereKey($id)->value('name');

        if ($storeName === null) {
            return response()->json(['error' => 'Store not found'], 404);
        }

        $confirmedWith = $this->confirmationForm($typed, $storeName);

        return $this->withErrorResponse('Purge Store', 'Failed to permanently delete store', function () use ($request, $id, $confirmedWith) {
            try {
                $removed = $this->deletionService->purgeStore($id, $request->user(), $confirmedWith);
            } catch (StoreActionBlockedException $e) {
                return response()->json(['error' => $e->getMessage()], 422);
            }

            if ($removed === null) {
                return response()->json(['error' => 'Store not found'], 404);
            }

            return response()->json([
                'message' => 'Store permanently deleted',
                'removed' => $removed,
            ]);
        });
    }

    private function confirmationForm(string $typed, string $storeName): string
    {
        if (mb_strtolower(trim($typed)) === mb_strtolower(trim($storeName))) {
            return 'store_name';
        }

        if ($typed === self::LEGACY_PURGE_CONFIRMATION) {
            return 'legacy_phrase';
        }

        throw ValidationException::withMessages([
            'confirmation' => 'Type the store name to confirm this permanent deletion.',
        ]);
    }
}
