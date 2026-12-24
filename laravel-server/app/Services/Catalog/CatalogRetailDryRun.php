<?php

namespace App\Services\Catalog;

use App\Models\Catalog\CatalogObservation;
use App\Models\Catalog\CatalogProduct;
use App\Models\Catalog\CatalogVariant;
use Illuminate\Support\Facades\DB;

class CatalogRetailDryRun
{
    public const CHUNK = 500;

    private const IDENTITY = ['name', 'generic_name', 'strength', 'dosage_form', 'pack_size', 'barcode', 'nafdac_number', 'manufacturer'];

    public function __construct(
        private readonly CatalogRetailMatcher $retail,
        private readonly CatalogCandidateFinder $finder,
        private readonly CatalogDecisionApplier $decisions,
    ) {}

    /**
     * @return array{total_possible: int, eligible: int, would_group: int, would_stay_possible: int, reasons: array<string, int>, samples: array<string, list<array<string, ?string>>>}
     */
    public function run(int $limit = 25, int $chunk = self::CHUNK): array
    {
        $outcomes = [CatalogRetailMatcher::WOULD_GROUP, ...CatalogRetailMatcher::REASONS];
        $counts = array_fill_keys($outcomes, 0);
        $samples = array_fill_keys($outcomes, []);

        $this->decisions->preload();
        try {
            DB::table('catalog_matches as m')->join('catalog_observations as o', 'o.id', '=', 'm.observation_id')
                ->leftJoin('stores as s', 's.id', '=', 'o.store_id')
                ->where('m.confidence', FamilyMatch::POSSIBLE)->whereNull('o.removed_at')
                ->select(['m.observation_id', 'o.store_id', 'o.store_product_id', 's.name as store_name', ...array_map(fn (string $c) => "o.{$c}", self::IDENTITY)])
                ->chunkById($chunk, function ($rows) use (&$counts, &$samples, $limit) {
                    foreach ($rows as $row) {
                        $result = $this->evaluate($row);
                        $counts[$result['outcome']]++;
                        if (count($samples[$result['outcome']]) < $limit) {
                            $samples[$result['outcome']][] = [
                                'observation_id' => $row->observation_id,
                                'store_name' => $row->store_name,
                                'observation_name' => $row->name,
                                'candidate_family_name' => $result['family'] === null ? null : $this->retail->familyName($result['family']),
                            ];
                        }
                    }
                }, 'm.observation_id', 'observation_id');
        } finally {
            $this->decisions->forget();
        }

        $total = array_sum($counts);

        return [
            'total_possible' => $total,
            'eligible' => $total - $counts[CatalogRetailMatcher::OBSERVATION_HAS_STRENGTH_OR_FORM],
            'would_group' => $counts[CatalogRetailMatcher::WOULD_GROUP],
            'would_stay_possible' => $total - $counts[CatalogRetailMatcher::WOULD_GROUP],
            'reasons' => array_diff_key($counts, [CatalogRetailMatcher::WOULD_GROUP => true]),
            'samples' => $samples,
        ];
    }

    /** @return array{outcome: string, family: ?array<string, mixed>} */
    private function evaluate(object $row): array
    {
        $fields = array_intersect_key((array) $row, array_flip(self::IDENTITY));
        $observation = (new CatalogObservation)->forceFill(['store_id' => $row->store_id, 'store_product_id' => $row->store_product_id]);
        $families = $this->finder->families($fields, CatalogIdentityKey::family(CatalogEntryBuilder::familyFields($fields)))
            ->map(fn (CatalogProduct $family) => [
                ...$family->only(['id', 'brand', 'generic_name', 'strength', 'dosage_form', 'manufacturer']),
                'barcodes' => $family->variants->pluck('barcode')->filter()->values()->all(),
                'nafdac_numbers' => $family->variants->pluck('nafdac_number')->filter()->values()->all(),
                'variant_ids' => $family->variants->map(fn (CatalogVariant $v) => $v->id)->all(),
            ])->all();

        return $this->retail->evaluate($fields, $families, $this->decisions->outcome($observation));
    }
}
