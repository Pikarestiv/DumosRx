<?php

namespace App\Http\Controllers\Api\App;

use App\Http\Controllers\Controller;
use App\Models\NafdacBarcodeLink;
use App\Models\NafdacProduct;
use App\Models\SystemConfig;
use App\Services\Catalog\NafdacCatalogImportService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class NafdacCatalogController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $since = max(0, (int) $request->query('since', 0));
        $afterId = max(0, (int) $request->query('after_id', 0));
        $perPage = min(2000, max(1, (int) $request->query('per_page', 1000)));
        $nrn = NafdacProduct::normalizeNrn((string) $request->query('nrn', ''));
        $search = NafdacProduct::normalizeName((string) $request->query('q', ''));
        $version = (int) (SystemConfig::getVal(NafdacCatalogImportService::VERSION_CONFIG_KEY) ?? 0);

        if ($since > 0 && $nrn === '' && $search === '' && $since >= $version) {
            return response()->json([
                'version' => $version,
                'has_more' => false,
                'next_after_id' => null,
                'items' => [],
            ]);
        }

        $query = NafdacProduct::query()
            ->select([
                'greenbook_product_id',
                'product_name',
                'normalized_name',
                'registration_number',
                'normalized_nrn',
                'category',
                'active_ingredients',
                'strength',
                'dosage_form',
                'route',
                'pack_size',
                'manufacturer_name',
                'applicant_name',
                'marketing_category',
                'atc_code',
                'status',
                'catalog_version',
            ])
            ->where('greenbook_product_id', '>', $afterId)
            ->orderBy('greenbook_product_id');

        if ($since > 0) {
            $query->where('catalog_version', '>', $since);
        }

        if ($nrn !== '') {
            $query->where('normalized_nrn', 'like', $nrn.'%');
        }

        if ($search !== '') {
            $query->where(function ($q) use ($search) {
                $q->where('normalized_name', 'like', '%'.$search.'%')
                    ->orWhere('normalized_nrn', 'like', strtoupper(str_replace(' ', '', $search)).'%');
            });
        }

        $rows = $query->limit($perPage + 1)->get();
        $hasMore = $rows->count() > $perPage;
        $items = $hasMore ? $rows->slice(0, $perPage)->values() : $rows->values();
        $nextAfterId = $hasMore ? $items->last()?->greenbook_product_id : null;

        return response()->json([
            'version' => $version,
            'has_more' => $hasMore,
            'next_after_id' => $nextAfterId,
            'items' => $items,
        ]);
    }

    public function lookupBarcode(string $barcode): JsonResponse
    {
        $clean = trim($barcode);
        if (strlen($clean) < 6 || strlen($clean) > 64) {
            return response()->json(['match' => null]);
        }

        $top = NafdacBarcodeLink::query()
            ->select('greenbook_product_id', DB::raw('COUNT(*) as votes'))
            ->where('barcode', $clean)
            ->groupBy('greenbook_product_id')
            ->orderByDesc('votes')
            ->first();

        if (! $top) {
            return response()->json(['match' => null]);
        }

        $product = NafdacProduct::find((int) $top->greenbook_product_id);

        return response()->json(['match' => $product]);
    }

    public function linkBarcode(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'barcode' => ['required', 'string', 'min:6', 'max:64'],
            'nafdac_number' => ['required', 'string', 'min:3', 'max:64'],
        ]);

        $barcode = trim((string) $validated['barcode']);
        $normalizedNrn = NafdacProduct::normalizeNrn((string) $validated['nafdac_number']);
        if ($normalizedNrn === '') {
            return response()->json(['linked' => false], 422);
        }

        $product = NafdacProduct::query()
            ->where('normalized_nrn', $normalizedNrn)
            ->orderByRaw("CASE WHEN status = 'Active' THEN 0 WHEN status = 'Ongoing Renewal' THEN 1 ELSE 2 END")
            ->first();

        if (! $product) {
            return response()->json(['linked' => false], 404);
        }

        $storeId = $request->header('X-Store-Id') ?: $request->user()?->store_id;
        NafdacBarcodeLink::updateOrCreate(
            ['barcode' => $barcode, 'store_id' => $storeId ? (string) $storeId : null],
            ['greenbook_product_id' => $product->greenbook_product_id, 'normalized_nrn' => $product->normalized_nrn],
        );

        return response()->json([
            'linked' => true,
            'greenbook_product_id' => $product->greenbook_product_id,
            'normalized_nrn' => $product->normalized_nrn,
        ]);
    }
}
