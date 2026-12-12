<?php

namespace App\Http\Controllers\Api\App;

use App\Http\Controllers\Controller;
use App\Models\NafdacProduct;
use App\Models\SystemConfig;
use App\Services\Catalog\NafdacCatalogImportService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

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
}
