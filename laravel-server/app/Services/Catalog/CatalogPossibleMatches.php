<?php

namespace App\Services\Catalog;

use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

class CatalogPossibleMatches
{
    public const PER_PAGE = 50;

    /** @return list<mixed> */
    private function columns(): array
    {
        return [
            'm.observation_id', 'm.confidence', 'm.differences', 'o.store_id', 'o.store_product_id', 'o.name', 'o.generic_name',
            'o.strength', 'o.dosage_form', 'o.pack_size', 'o.barcode', 'o.nafdac_number', 'o.manufacturer',
            DB::raw(CatalogPriceStats::CURRENCY_OF_ROW.' as currency'), 's.name as store_name', 'o.selling_price',
        ];
    }

    public function paginate(int $page, int $perPage = self::PER_PAGE): LengthAwarePaginator
    {
        $paginator = $this->review($this->base())
            ->orderByRaw("case m.confidence when 'conflict' then 0 when 'possible' then 1 else 2 end")
            ->orderBy('m.observation_id')
            ->paginate($perPage, $this->columns(), 'page', max(1, $page));

        return $paginator->setCollection(collect($this->withCandidates($paginator->getCollection()->map(fn ($row) => self::row($row))->all())));
    }

    /** @return array{possible: int, conflict: int, unmatched: int} */
    public function counts(): array
    {
        $byConfidence = $this->review($this->base())->groupBy('m.confidence')->selectRaw('m.confidence, count(*) as total')->pluck('total', 'm.confidence');

        return [
            'possible' => (int) ($byConfidence['possible'] ?? 0),
            'conflict' => (int) ($byConfidence['conflict'] ?? 0),
            'unmatched' => (int) ($byConfidence['none'] ?? 0),
        ];
    }

    /** @return list<array<string, mixed>> */
    public function forFamily(string $familyId): array
    {
        return $this->base()->whereIn('m.confidence', ['possible', 'conflict'])
            ->whereJsonContains('m.differences->candidate_family_ids', $familyId)
            ->orderByRaw("case m.confidence when 'conflict' then 0 else 1 end")->orderBy('m.observation_id')
            ->limit(self::PER_PAGE)->get($this->columns())->map(fn ($row) => self::row($row))->pipe(fn ($rows) => $this->withCandidates($rows->all()));
    }

    /**
     * @param  list<array<string, mixed>>  $rows
     * @return list<array<string, mixed>>
     */
    private function withCandidates(array $rows): array
    {
        $variantIds = array_values(array_unique(array_merge(...array_column($rows, 'candidate_variant_ids') ?: [[]])));
        $known = $variantIds === [] ? collect() : DB::table('catalog_variants as v')->join('catalog_products as p', 'p.id', '=', 'v.catalog_product_id')
            ->whereIn('v.id', $variantIds)->whereNull('v.merged_into_id')->get(['v.id as variant_id', 'p.id as family_id', 'p.brand as family_name', 'v.pack_size'])->keyBy('variant_id');

        return array_map(function (array $row) use ($known) {
            $row['candidates'] = collect($row['candidate_variant_ids'])->filter(fn ($id) => $known->has($id))->map(fn ($id) => [
                'variant_id' => $id,
                'family_id' => $known[$id]->family_id,
                'family_name' => $known[$id]->family_name,
                'pack_size' => $known[$id]->pack_size,
            ])->values()->all();

            return $row;
        }, $rows);
    }

    /** @param list<string> $familyIds
     * @return list<string> */
    public function familiesNeedingReview(array $familyIds): array
    {
        if ($familyIds === []) {
            return [];
        }
        $rows = $this->base()->whereIn('m.confidence', ['possible', 'conflict'])
            ->where(function (Builder $q) use ($familyIds) {
                foreach ($familyIds as $id) {
                    $q->orWhereJsonContains('m.differences->candidate_family_ids', $id);
                }
            })->get(['m.differences']);

        return $rows->flatMap(fn ($row) => json_decode($row->differences, true)['candidate_family_ids'] ?? [])->unique()->intersect($familyIds)->values()->all();
    }

    /** @return array<string, mixed> */
    public static function row(object $row): array
    {
        $differences = json_decode((string) $row->differences, true) ?: [];
        $fields = array_values(array_unique(array_filter(
            array_merge($differences['family'] ?? [], $differences['variant'] ?? []),
            fn ($field) => is_string($field) && $field !== 'split',
        )));
        $missing = array_values(array_filter($fields, fn (string $field) => str_ends_with($field, '_missing')));

        return [
            'observation_id' => $row->observation_id,
            'store_id' => $row->store_id,
            'store_product_id' => $row->store_product_id,
            'store_name' => $row->store_name,
            'currency' => $row->currency,
            'selling_price' => CatalogPriceStats::money($row->selling_price),
            'confidence' => $row->confidence,
            'name' => $row->name,
            'generic_name' => $row->generic_name,
            'strength' => $row->strength,
            'dosage_form' => $row->dosage_form,
            'pack_size' => $row->pack_size,
            'barcode' => $row->barcode,
            'nafdac_number' => $row->nafdac_number,
            'manufacturer' => $row->manufacturer,
            'candidate_family_ids' => $differences['candidate_family_ids'] ?? [],
            'candidate_variant_ids' => $differences['candidate_variant_ids'] ?? [],
            'differing_fields' => array_values(array_diff($fields, $missing)),
            'missing_fields' => array_map(fn (string $field) => substr($field, 0, -strlen('_missing')), $missing),
            'derived_strength' => $differences['derived_strength'] ?? null,
            'derived_form' => $differences['derived_form'] ?? null,
        ];
    }

    private function base(): Builder
    {
        return DB::table('catalog_matches as m')->join('catalog_observations as o', 'o.id', '=', 'm.observation_id')
            ->leftJoin('stores as s', 's.id', '=', 'o.store_id')->whereNull('o.removed_at');
    }

    private function review(Builder $query): Builder
    {
        return $query->where(fn (Builder $q) => $q->whereIn('m.confidence', ['possible', 'conflict'])
            ->orWhere(fn (Builder $w) => $w->where('m.confidence', 'none')->whereNull('m.variant_id')->whereNotNull('m.differences->candidate_family_ids')));
    }
}
