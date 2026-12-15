<?php

namespace App\Services\Catalog;

use App\Models\NafdacBarcodeLink;
use App\Models\NafdacProduct;
use App\Models\Store;
use App\Models\SystemConfig;
use App\Models\User;
use App\Services\ProductImages\ProductImageAccess;
use App\Services\Sync\SyncOwnershipResolver;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Schema;

class NafdacCatalogService
{
    private const SELECT_COLUMNS = [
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
    ];

    public function __construct(
        private SyncOwnershipResolver $ownership,
        private ProductImageAccess $productAccess,
    ) {}

    /**
     * @return array{version: int, has_more: bool, next_after_id: int|null, reset: bool, items: array<int, mixed>}
     */
    public function listCatalog(Request $request): array
    {
        if (! Schema::hasTable('nafdac_products')) {
            return [
                'version' => 0,
                'has_more' => false,
                'next_after_id' => null,
                'reset' => false,
                'items' => [],
            ];
        }

        $rawNrn = trim((string) $request->query('nrn', ''));
        $rawSearch = trim((string) $request->query('q', ''));
        $nrn = NafdacProduct::normalizeNrn($rawNrn);
        $search = NafdacProduct::normalizeName($rawSearch);
        $searchNrn = NafdacProduct::normalizeNrn($rawSearch);
        $liveVersion = (int) (SystemConfig::getVal(NafdacCatalogImportService::VERSION_CONFIG_KEY) ?? 0);

        if (($rawNrn !== '' && $nrn === '') || ($rawSearch !== '' && $search === '' && $searchNrn === '')) {
            return [
                'version' => $liveVersion,
                'has_more' => false,
                'next_after_id' => null,
                'reset' => false,
                'items' => [],
            ];
        }

        $isFilteredSearch = $rawNrn !== '' || $rawSearch !== '';
        $since = max(0, (int) $request->query('since', 0));
        $afterId = max(0, (int) $request->query('after_id', 0));
        $perPage = min(2000, max(1, (int) $request->query('per_page', 1000)));
        $requestedSnapshot = max(0, (int) $request->query('snapshot_version', 0));
        $reset = false;

        if (! $isFilteredSearch && $since > $liveVersion) {
            $reset = true;
            $since = 0;
        }

        $targetVersion = (! $isFilteredSearch && $requestedSnapshot > 0 && $requestedSnapshot <= $liveVersion)
            ? $requestedSnapshot
            : $liveVersion;

        if (! $isFilteredSearch && ! $reset && $since > 0 && $since >= $targetVersion) {
            return [
                'version' => $targetVersion,
                'has_more' => false,
                'next_after_id' => null,
                'reset' => false,
                'items' => [],
            ];
        }

        $query = NafdacProduct::query()
            ->select(self::SELECT_COLUMNS)
            ->where('greenbook_product_id', '>', $afterId)
            ->orderBy('greenbook_product_id');

        if (! $isFilteredSearch && $targetVersion > 0) {
            $query->where('catalog_version', '<=', $targetVersion);
        }

        if ($since > 0) {
            $query->where('catalog_version', '>', $since);
        }

        if ($nrn !== '') {
            $query->where('normalized_nrn', 'like', $nrn.'%');
        }

        if ($search !== '' || $searchNrn !== '') {
            $query->where(function ($q) use ($search, $searchNrn) {
                if ($search !== '') {
                    $q->where('normalized_name', 'like', '%'.$search.'%');
                }
                if ($searchNrn !== '') {
                    $q->orWhere('normalized_nrn', 'like', $searchNrn.'%');
                }
            });
        }

        $rows = $query->limit($perPage + 1)->get();
        $hasMore = $rows->count() > $perPage;
        $items = $hasMore ? $rows->slice(0, $perPage)->values() : $rows->values();
        $nextAfterId = $hasMore ? $items->last()?->greenbook_product_id : null;

        return [
            'version' => $targetVersion,
            'has_more' => $hasMore,
            'next_after_id' => $nextAfterId,
            'reset' => $reset,
            'items' => $items->all(),
        ];
    }

    public function lookupBarcode(string $rawBarcode, ?User $user, ?string $headerStoreId): ?NafdacProduct
    {
        if (! Schema::hasTable('nafdac_products') || ! Schema::hasTable('nafdac_barcode_links')) {
            return null;
        }

        $clean = trim($rawBarcode);
        if (strlen($clean) < 6 || strlen($clean) > 64) {
            return null;
        }

        $callerStoreId = $user ? $this->resolveVerifiedCallerStoreIdOrNull($user, $headerStoreId) : null;

        $query = NafdacBarcodeLink::query()
            ->join('nafdac_products', 'nafdac_products.greenbook_product_id', '=', 'nafdac_barcode_links.greenbook_product_id')
            ->where('nafdac_barcode_links.barcode', $clean)
            ->groupBy('nafdac_barcode_links.greenbook_product_id', 'nafdac_products.status')
            ->orderByRaw('COUNT(*) DESC');

        if ($callerStoreId !== null) {
            $query->orderByRaw(
                'MAX(CASE WHEN nafdac_barcode_links.store_id = ? THEN 1 ELSE 0 END) DESC',
                [$callerStoreId],
            );
        }

        $top = $query
            ->orderByRaw("CASE WHEN nafdac_products.status = 'Active' THEN 0 WHEN nafdac_products.status = 'Ongoing Renewal' THEN 1 ELSE 2 END ASC")
            ->orderByRaw('MAX(nafdac_barcode_links.updated_at) DESC')
            ->orderBy('nafdac_barcode_links.greenbook_product_id')
            ->select('nafdac_barcode_links.greenbook_product_id')
            ->first();

        if (! $top) {
            return null;
        }

        return NafdacProduct::find((int) $top->greenbook_product_id);
    }

    /**
     * @param  array<string, mixed>  $payload
     * @return array{status: int, body: array<string, mixed>}
     */
    public function linkBarcode(User $user, ?string $headerStoreId, array $payload): array
    {
        if (! Schema::hasTable('nafdac_products') || ! Schema::hasTable('nafdac_barcode_links')) {
            return ['status' => 200, 'body' => ['linked' => false, 'reason' => 'unavailable']];
        }

        /** @var \Laravel\Sanctum\Contracts\HasAbilities|null $token */
        $token = $user->currentAccessToken();
        if ($token instanceof \Laravel\Sanctum\PersonalAccessToken && $token->name === 'Impersonation Token') {
            return ['status' => 403, 'body' => ['linked' => false, 'message' => 'Impersonated sessions are read-only.']];
        }

        if (! $this->productAccess->mayEditProducts($user)) {
            return ['status' => 403, 'body' => ['linked' => false, 'message' => 'You do not have permission to manage products.']];
        }

        $ownedStoreIds = $this->ownership->resolveOwnershipIdentity($user)['storeIds'];
        $requested = $headerStoreId !== null ? trim($headerStoreId) : '';

        if ($requested !== '') {
            if (! in_array($requested, $ownedStoreIds, true)) {
                return ['status' => 403, 'body' => ['linked' => false, 'message' => 'You do not have access to this store.']];
            }
            $storeId = $requested;
        } elseif ($user->store_id && in_array($user->store_id, $ownedStoreIds, true)) {
            $storeId = (string) $user->store_id;
        } elseif (count($ownedStoreIds) === 1) {
            $storeId = (string) $ownedStoreIds[0];
        } else {
            return ['status' => 422, 'body' => ['linked' => false, 'message' => 'A valid X-Store-Id header is required to link barcodes.']];
        }

        if (strlen($storeId) > 64) {
            return ['status' => 422, 'body' => ['linked' => false, 'message' => 'Invalid store identifier.']];
        }

        $store = Store::find($storeId);
        if (! $store) {
            return ['status' => 403, 'body' => ['linked' => false, 'message' => 'Store not found.']];
        }

        if ($store->is_demo) {
            return ['status' => 200, 'body' => ['linked' => false, 'reason' => 'demo_store']];
        }

        $barcode = trim((string) $payload['barcode']);
        $normalizedNrn = NafdacProduct::normalizeNrn((string) $payload['nafdac_number']);
        if (! NafdacProduct::isValidNormalizedNrn($normalizedNrn)) {
            return ['status' => 422, 'body' => ['linked' => false, 'message' => 'Invalid NAFDAC registration number.']];
        }

        $product = $this->resolveUnambiguousGreenbookProduct(
            $normalizedNrn,
            isset($payload['greenbook_product_id']) ? (int) $payload['greenbook_product_id'] : 0,
            isset($payload['product_name']) ? (string) $payload['product_name'] : '',
            $reason,
        );

        if (! $product) {
            return ['status' => 200, 'body' => ['linked' => false, 'reason' => $reason]];
        }

        $now = now()->utc()->format('Y-m-d H:i:s');
        NafdacBarcodeLink::upsert(
            [[
                'barcode' => $barcode,
                'store_id' => $storeId,
                'greenbook_product_id' => $product->greenbook_product_id,
                'normalized_nrn' => $product->normalized_nrn,
                'created_at' => $now,
                'updated_at' => $now,
            ]],
            ['barcode', 'store_id'],
            ['greenbook_product_id', 'normalized_nrn', 'updated_at'],
        );

        return [
            'status' => 200,
            'body' => [
                'linked' => true,
                'greenbook_product_id' => $product->greenbook_product_id,
                'normalized_nrn' => $product->normalized_nrn,
            ],
        ];
    }

    private function resolveUnambiguousGreenbookProduct(
        string $normalizedNrn,
        int $greenbookProductId,
        string $rawProductName,
        ?string &$failureReason = null,
    ): ?NafdacProduct {
        if ($greenbookProductId > 0) {
            $byId = NafdacProduct::query()
                ->where('greenbook_product_id', $greenbookProductId)
                ->where('normalized_nrn', $normalizedNrn)
                ->first();
            if ($byId) {
                return $byId;
            }
        }

        $candidates = NafdacProduct::query()
            ->where('normalized_nrn', $normalizedNrn)
            ->orderByRaw("CASE WHEN status = 'Active' THEN 0 WHEN status = 'Ongoing Renewal' THEN 1 ELSE 2 END")
            ->orderBy('greenbook_product_id')
            ->get();

        if ($candidates->isEmpty()) {
            $failureReason = 'not_in_greenbook';

            return null;
        }

        if ($candidates->count() > 1) {
            $nameHint = NafdacProduct::normalizeName($rawProductName);
            if ($nameHint !== '') {
                $nameMatches = $candidates->where('normalized_name', $nameHint)->values();
                if ($nameMatches->isNotEmpty()) {
                    $candidates = $nameMatches;
                }
            }

            $distinctIdentities = $candidates
                ->map(fn (NafdacProduct $p): string => $p->normalized_name.'|'.strtolower(trim((string) $p->strength)))
                ->unique()
                ->count();

            if ($distinctIdentities > 1) {
                $failureReason = 'ambiguous_nrn';

                return null;
            }
        }

        return $candidates->first();
    }

    private function resolveVerifiedCallerStoreIdOrNull(User $user, ?string $headerStoreId): ?string
    {
        $ownedStoreIds = $this->ownership->resolveOwnershipIdentity($user)['storeIds'];
        $requested = $headerStoreId !== null ? trim($headerStoreId) : '';
        if ($requested !== '' && in_array($requested, $ownedStoreIds, true)) {
            return $requested;
        }
        if ($user->store_id && in_array($user->store_id, $ownedStoreIds, true)) {
            return (string) $user->store_id;
        }

        return count($ownedStoreIds) === 1 ? (string) $ownedStoreIds[0] : null;
    }
}
