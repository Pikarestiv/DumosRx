<?php

namespace App\Services\Catalog;

use App\Models\Catalog\CatalogDecision;
use App\Models\Catalog\CatalogProduct;
use App\Models\Catalog\CatalogVariant;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class CatalogDecisionLabels
{
    private const FAMILY_LIMIT = 60;

    private const VALUE_LIMIT = 40;

    /** @var array<string, string> */
    private array $observations = [];

    /** @var array<string, string> */
    private array $families = [];

    /** @var array<string, CatalogVariant> */
    private array $variants = [];

    /** @param Collection<int, CatalogDecision> $decisions */
    public function __construct(Collection $decisions)
    {
        $keys = $decisions->map(fn (CatalogDecision $d) => $this->observationKey($d))->filter()->values();
        $this->observations = $this->loadObservations($keys->pluck('store_product_id')->all(), $keys->all());
        $this->loadCatalogEntries($decisions);
    }

    public function label(CatalogDecision $decision): string
    {
        return match ($decision->type) {
            'override' => $this->override($decision->target),
            'merge' => implode(' into ', array_map(fn (array $o) => $this->owner($o[0], $o[1]), $this->owners($decision))),
            default => $this->observation($decision),
        };
    }

    /** @return list<array{0: string, 1: string}> */
    private function owners(CatalogDecision $decision): array
    {
        $target = $decision->target;

        return match ($decision->type) {
            'override' => [[(string) $target['owner_type'], (string) $target['owner_id']]],
            'merge' => array_map(fn (string $id) => [$target['kind'] === 'families' ? 'family' : 'variant', $id], [(string) $target['absorbed_id'], (string) $target['survivor_id']]),
            default => [],
        };
    }

    /** @return array{store_id: string, store_product_id: string}|null */
    private function observationKey(CatalogDecision $decision): ?array
    {
        $key = $decision->target['observation'] ?? $decision->target['a']['observation'] ?? null;

        return is_array($key) && isset($key['store_id'], $key['store_product_id']) ? ['store_id' => $key['store_id'], 'store_product_id' => $key['store_product_id']] : null;
    }

    /** @return array<string, string> */
    private function loadObservations(array $productIds, array $keys): array
    {
        $rows = DB::table('catalog_observations as o')->leftJoin('stores as s', 's.id', '=', 'o.store_id')
            ->whereIn('o.store_product_id', $productIds)->get(['o.store_id', 'o.store_product_id', 'o.name', 's.name as store_name']);
        $wanted = array_flip(array_map(fn (array $k) => $k['store_id'].'|'.$k['store_product_id'], $keys));
        $labels = [];
        foreach ($rows as $row) {
            $id = $row->store_id.'|'.$row->store_product_id;
            if (isset($wanted[$id])) {
                $labels[$id] = $row->store_name === null ? (string) $row->name : $row->name.' ('.$row->store_name.')';
            }
        }

        return $labels;
    }

    /** @param Collection<int, CatalogDecision> $decisions */
    private function loadCatalogEntries(Collection $decisions): void
    {
        $owned = fn (string $type) => $decisions->flatMap(fn (CatalogDecision $d) => array_column(array_filter($this->owners($d), fn (array $o) => $o[0] === $type), 1))->unique()->values()->all();
        $variantIds = $owned('variant');
        $this->variants = CatalogVariant::whereIn('id', $variantIds)->get(['id', 'catalog_product_id', 'pack_size'])->keyBy('id')->all();
        $familyIds = [...$owned('family'), ...array_map(fn (CatalogVariant $v) => $v->catalog_product_id, array_values($this->variants))];
        $this->families = CatalogProduct::whereIn('id', $familyIds)->get(['id', 'brand', 'generic_name'])
            ->mapWithKeys(fn (CatalogProduct $f) => [$f->id => Str::limit((string) ($f->brand ?: $f->generic_name ?: 'Unnamed product'), self::FAMILY_LIMIT)])->all();
    }

    private function observation(CatalogDecision $decision): string
    {
        $key = $this->observationKey($decision);

        return $key === null ? 'Unknown store product' : ($this->observations[$key['store_id'].'|'.$key['store_product_id']] ?? 'Removed store product');
    }

    private function override(array $target): string
    {
        $owner = $this->owner((string) $target['owner_type'], (string) $target['owner_id']);
        if ($target['field'] === 'status') {
            return $owner;
        }

        return $target['field'].' set to "'.Str::limit((string) $target['value'], self::VALUE_LIMIT).'" on '.$owner;
    }

    private function owner(string $type, string $id): string
    {
        if ($type === 'family') {
            return $this->families[$id] ?? 'Removed product';
        }
        $variant = $this->variants[$id] ?? null;
        if ($variant === null) {
            return 'Removed variant';
        }

        return trim(($this->families[$variant->catalog_product_id] ?? 'Removed product').' '.($variant->pack_size ?? ''));
    }
}
