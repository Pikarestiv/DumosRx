<?php

namespace App\Http\Controllers\Api\App;

use App\Http\Controllers\Controller;
use App\Services\Catalog\NafdacCatalogService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class NafdacCatalogController extends Controller
{
    public function __construct(private NafdacCatalogService $catalog) {}

    public function index(Request $request): JsonResponse
    {
        $nrn = $request->query('nrn');
        $q = $request->query('q');
        if (($nrn !== null && ! is_string($nrn)) || ($q !== null && ! is_string($q))) {
            return response()->json(['message' => 'Query parameters nrn and q must be strings.'], 422);
        }

        return response()->json($this->catalog->listCatalog($request));
    }

    public function lookupBarcodeQuery(Request $request): JsonResponse
    {
        $barcode = $request->query('barcode', '');
        if (! is_string($barcode)) {
            return response()->json(['match' => null]);
        }

        return $this->respondBarcodeLookup($request, $barcode);
    }

    public function lookupBarcode(Request $request, string $barcode): JsonResponse
    {
        return $this->respondBarcodeLookup($request, $barcode);
    }

    public function linkBarcode(Request $request): JsonResponse
    {
        $user = $request->user();
        if (! $user) {
            return response()->json(['linked' => false], 401);
        }

        $validated = $request->validate([
            'barcode' => ['required', 'string', 'min:6', 'max:64'],
            'nafdac_number' => ['required', 'string', 'min:3', 'max:64'],
            'greenbook_product_id' => ['nullable', 'integer', 'min:1'],
            'product_name' => ['nullable', 'string', 'max:255'],
        ]);

        $result = $this->catalog->linkBarcode(
            $user,
            $request->header('X-Store-Id') ?? (is_string($request->input('store_id')) ? $request->input('store_id') : null),
            $validated,
        );

        return response()->json($result['body'], $result['status']);
    }

    private function respondBarcodeLookup(Request $request, string $barcode): JsonResponse
    {
        $match = $this->catalog->lookupBarcode(
            $barcode,
            $request->user(),
            $request->header('X-Store-Id'),
        );

        return response()->json(['match' => $match]);
    }
}
