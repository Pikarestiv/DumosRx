<?php

namespace App\Services\Catalog;

use App\Models\Catalog\CatalogProduct;
use App\Models\Catalog\CatalogVariant;
use App\Models\NafdacProduct;
use Illuminate\Support\Collection;

class CatalogCandidateFinder
{
    public const LIMIT = 50;

    private const MIN_BARCODE_LENGTH = 8;

    /**
     * @return Collection<int, CatalogProduct>
     */
    public function families(array $observation, string $familyKey): Collection
    {
        $ids = CatalogProduct::where('identity_key', $familyKey)->pluck('id');

        $leads = array_values(array_unique(array_filter([
            CatalogNormalizer::leadWord($observation['name'] ?? null),
            CatalogNormalizer::leadWord($observation['generic_name'] ?? null),
        ])));
        if ($leads !== []) {
            $strength = CatalogNormalizer::strength($observation['strength'] ?? null);
            $strength = $strength !== '' ? $strength : (CatalogNameHints::derived($observation)['derived_strength'] ?? '');
            $ids = $ids->merge(CatalogProduct::whereIn('name_key', $leads)
                ->when($strength !== '', fn ($q) => $q->whereIn('strength_key', [$strength, '']))
                ->whereNull('merged_into_id')
                ->orderBy('id')->limit(self::LIMIT)->pluck('id'));
        }

        $ids = $ids->merge($this->identifierFamilyIds($observation));

        $families = CatalogProduct::whereIn('id', $ids->unique()->all())->orderBy('id')->get()
            ->map(fn (CatalogProduct $f) => $f->merged_into_id === null ? $f : CatalogSurvivor::family($f->id))
            ->filter()->unique('id')->values();

        $variants = CatalogVariant::whereIn('catalog_product_id', $families->pluck('id')->all())
            ->whereNull('merged_into_id')->orderBy('id')->get()->groupBy('catalog_product_id');

        return $families->each(fn (CatalogProduct $f) => $f->setRelation('variants', $variants->get($f->id, collect())));
    }

    private function identifierFamilyIds(array $observation): Collection
    {
        $digits = CatalogNormalizer::barcode($observation['barcode'] ?? null) ?? '';
        $barcodes = strlen($digits) >= self::MIN_BARCODE_LENGTH ? $this->barcodeForms(trim((string) $observation['barcode']), $digits) : [];
        $nrn = NafdacProduct::normalizeNrn($observation['nafdac_number'] ?? null);
        $nrn = NafdacProduct::isValidNormalizedNrn($nrn) ? $nrn : null;
        if ($barcodes === [] && $nrn === null) {
            return collect();
        }

        return CatalogVariant::where(function ($q) use ($barcodes, $nrn, $observation) {
            if ($barcodes !== []) {
                $q->whereIn('barcode', $barcodes);
            }
            if ($nrn !== null) {
                $q->orWhereIn('nafdac_number', array_unique([trim((string) $observation['nafdac_number']), $nrn]))
                    ->orWhereIn('greenbook_product_id', NafdacProduct::where('normalized_nrn', $nrn)->select('greenbook_product_id'));
            }
        })->orderBy('id')->limit(self::LIMIT)->get(['id', 'catalog_product_id', 'merged_into_id'])
            ->map(fn (CatalogVariant $v) => $v->merged_into_id === null ? $v->catalog_product_id : CatalogSurvivor::variant($v->id)?->catalog_product_id)
            ->filter();
    }

    /** @return list<string> */
    private function barcodeForms(string $raw, string $digits): array
    {
        $trimmed = ltrim($digits, '0');
        $forms = [$raw, $digits, $trimmed];
        foreach (CatalogMatcher::GTIN_LENGTHS as $length) {
            if (strlen($trimmed) <= $length) {
                $forms[] = str_pad($trimmed, $length, '0', STR_PAD_LEFT);
            }
        }

        return array_values(array_unique($forms));
    }
}
