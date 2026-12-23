<?php

namespace App\Services\Catalog;

use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

class CatalogPossibleMatches
{
    public const PER_PAGE = 50;

    private const COLUMNS = [
        'm.observation_id', 'm.confidence', 'm.differences', 'o.store_id', 'o.store_product_id', 'o.name', 'o.generic_name',
        'o.strength', 'o.dosage_form', 'o.pack_size', 'o.barcode', 'o.nafdac_number', 'o.manufacturer',
    ];

    public function paginate(int $page): LengthAwarePaginator
    {
        $paginator = $this->review($this->base())
            ->orderByRaw("case m.confidence when 'conflict' then 0 when 'possible' then 1 else 2 end")
            ->orderBy('m.observation_id')
            ->paginate(self::PER_PAGE, self::COLUMNS, 'page', max(1, $page));

        return $paginator->setCollection($paginator->getCollection()->map(fn ($row) => self::row($row)));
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
            ->limit(self::PER_PAGE)->get(self::COLUMNS)->map(fn ($row) => self::row($row))->all();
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

        return [
            'observation_id' => $row->observation_id,
            'store_id' => $row->store_id,
            'store_product_id' => $row->store_product_id,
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
            'differing_fields' => $fields,
        ];
    }

    private function base(): Builder
    {
        return DB::table('catalog_matches as m')->join('catalog_observations as o', 'o.id', '=', 'm.observation_id')->whereNull('o.removed_at');
    }

    private function review(Builder $query): Builder
    {
        return $query->where(fn (Builder $q) => $q->whereIn('m.confidence', ['possible', 'conflict'])
            ->orWhere(fn (Builder $w) => $w->where('m.confidence', 'none')->whereNull('m.variant_id')->whereNotNull('m.differences->candidate_family_ids')));
    }
}
