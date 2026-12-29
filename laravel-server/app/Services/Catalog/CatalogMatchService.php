<?php

namespace App\Services\Catalog;

use App\Models\Catalog\CatalogMatch;
use App\Models\Catalog\CatalogObservation;
use App\Models\Catalog\CatalogProduct;
use App\Models\Catalog\CatalogVariant;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

class CatalogMatchService
{
    public const CHUNK = 500;

    private const IDENTITY = ['name', 'generic_name', 'strength', 'dosage_form', 'pack_size', 'barcode', 'nafdac_number', 'manufacturer'];

    private const MAX_SPLITS = 10;

    private const RANK = [FamilyMatch::CONFLICT => 3, FamilyMatch::HIGH => 2, FamilyMatch::POSSIBLE => 1, FamilyMatch::NONE => 0];

    public function __construct(
        private readonly CatalogMatcher $matcher,
        private readonly CatalogCandidateFinder $finder,
        private readonly CatalogDecisionApplier $decisions,
        private readonly CatalogEntryBuilder $builder,
    ) {}

    public function matchObservation(CatalogObservation $observation): CatalogMatch
    {
        if ($observation->removed_at !== null) {
            return $this->keepRemoved($observation);
        }

        $outcome = $this->decisions->outcome($observation);
        if ($outcome['ignored']) {
            return $this->store($observation, null, FamilyMatch::NONE, ['decision' => 'ignore']);
        }
        if ($outcome['variant'] !== null) {
            $this->builder->activate($outcome['variant']);
            if ($outcome['variant']->family !== null) {
                $this->builder->activate($outcome['variant']->family);
            }

            return $this->store($observation, $outcome['variant']->id, FamilyMatch::HIGH, ['decision' => 'same']);
        }

        return $this->evaluate($observation, $observation->only(self::IDENTITY), $outcome['forbidden']);
    }

    /** @param list<string> $observationIds */
    public function rematch(array $observationIds): void
    {
        foreach (CatalogObservation::whereIn('id', $observationIds)->get() as $observation) {
            $this->matchObservation($observation);
        }
    }

    public function rebuild(): void
    {
        $cursor = null;
        do {
            $result = $this->rebuildBatch($cursor, INF);
            $cursor = $result->nextCursor;
        } while (! $result->done);
    }

    public function rebuildBatch(?array $cursor, float $budgetSeconds, int $chunk = self::CHUNK): BatchResult
    {
        $deadline = BatchResult::deadline($budgetSeconds);
        $done = false;
        $this->decisions->preload();

        try {
            if ($cursor === null) {
                CatalogMatch::query()->delete();
                $cursor = ['phase' => 'observations', 'after' => null, 'after_decision' => null];
            }
            do {
                if ($cursor['phase'] === 'observations') {
                    $this->rebuildObservations($cursor, $chunk);
                } else {
                    $done = $this->rebuildDecisionKeys($cursor, $chunk);
                }
            } while (! $done && ! BatchResult::expired($deadline));
        } finally {
            $this->decisions->forget();
        }
        if ($done) {
            CatalogMissingCounts::refresh();
        }
        $live = CatalogObservation::whereNull('removed_at');

        return new BatchResult(
            $cursor['after'] === null ? 0 : (clone $live)->where('id', '<=', $cursor['after'])->count(),
            $live->count(),
            $cursor,
            $done,
        );
    }

    private function rebuildObservations(array &$cursor, int $chunk): void
    {
        $observations = CatalogObservation::whereNull('removed_at')->when($cursor['after'], fn ($q, $after) => $q->where('id', '>', $after))
            ->orderBy('id')->limit($chunk)->get();
        $observations->each(fn (CatalogObservation $o) => $this->matchObservation($o));
        $cursor['after'] = $observations->last()->id ?? $cursor['after'];
        if ($observations->count() < $chunk) {
            $cursor['phase'] = 'decisions';
        }
    }

    private function rebuildDecisionKeys(array &$cursor, int $chunk): bool
    {
        $page = $this->decisions->observationKeysAfter($cursor['after_decision'] ?? null, $chunk);
        foreach ($page['keys'] as $key) {
            $observation = CatalogObservation::where($key)->whereNull('removed_at')->first();
            if ($observation !== null) {
                $this->matchObservation($observation);
            }
        }
        $cursor['after_decision'] = $page['last'] ?? $cursor['after_decision'] ?? null;
        if ($page['count'] === $chunk) {
            return false;
        }
        $this->archiveOrphans();

        return true;
    }

    /** @param list<string> $forbidden */
    private function evaluate(CatalogObservation $observation, array $fields, array $forbidden): CatalogMatch
    {
        $familyKey = CatalogIdentityKey::family(CatalogEntryBuilder::familyFields($fields));
        $exactId = CatalogSurvivor::family(CatalogProduct::where('identity_key', $familyKey)->value('id'))?->id;
        $families = $this->finder->families($fields, $familyKey);
        $results = $this->matcher->matchFamilies($fields, $families->map($this->familyInput(...))->all());
        $ranked = $families
            ->map(fn (CatalogProduct $family, int $i) => [$family, $this->promote($results[$i], $family->id === $exactId)])
            ->sortBy(fn (array $pair) => [-self::RANK[$pair[1]->confidence], $pair[0]->id === $exactId ? 0 : 1, $pair[0]->id])
            ->values();
        [$best, $result] = $ranked->first() ?? [null, null];

        if ($result === null || $result->confidence === FamilyMatch::NONE) {
            $family = $this->builder->family($fields, $familyKey);
            $family->setRelation('variants', $family->variants()->whereNull('merged_into_id')->orderBy('id')->get());

            return $this->attach($observation, $fields, $family, $this->promote($this->matcher->matchFamily($fields, $this->familyInput($family)), true), $forbidden);
        }
        if ($result->confidence === FamilyMatch::HIGH) {
            return $this->attach($observation, $fields, $best, $result, $forbidden);
        }

        $candidates = $ranked->filter(fn (array $pair) => $pair[1]->confidence !== FamilyMatch::NONE)->pluck(0);

        return $this->store($observation, null, $result->confidence, [
            ...$result->derived,
            'family' => $result->differences,
            'candidate_family_ids' => $candidates->pluck('id')->all(),
            'candidate_variant_ids' => $candidates->flatMap(fn (CatalogProduct $f) => $f->variants->pluck('id'))->all(),
        ]);
    }

    /** @param list<string> $forbidden */
    private function attach(CatalogObservation $observation, array $fields, CatalogProduct $family, FamilyMatch $familyMatch, array $forbidden): CatalogMatch
    {
        $conflicts = [];
        foreach ($family->variants->sortBy(fn (CatalogVariant $v) => $v->split_from_id === null ? 0 : 1) as $variant) {
            $result = $this->matcher->matchVariant($fields, $variant->only(['pack_size', 'barcode', 'nafdac_number']));
            if ($result->outcome === VariantMatch::SAME && ! in_array($variant->id, $forbidden, true)) {
                return $this->grouped($observation, $family, $variant, $familyMatch, $result->differences);
            }
            if ($result->outcome === VariantMatch::CONFLICT) {
                $conflicts[] = $variant->id;
            }
        }

        if ($conflicts !== []) {
            return $this->store($observation, null, FamilyMatch::CONFLICT, [
                ...$familyMatch->derived, 'family' => $familyMatch->differences, 'candidate_family_ids' => [$family->id], 'candidate_variant_ids' => $conflicts,
            ]);
        }

        $variant = $this->builder->variant($family, $fields);
        $split = [];
        for ($hop = 0; in_array($variant->id, $forbidden, true) && $hop < self::MAX_SPLITS; $hop++) {
            $variant = $this->builder->variant($family, $fields, $variant->id);
            $split = ['split'];
        }
        if (in_array($variant->id, $forbidden, true)) {
            return $this->store($observation, null, FamilyMatch::NONE, [
                'decision' => 'different', 'candidate_family_ids' => [$family->id], 'candidate_variant_ids' => [$variant->id],
            ]);
        }

        return $this->grouped($observation, $family, $variant, $familyMatch, $split);
    }

    private function grouped(CatalogObservation $observation, CatalogProduct $family, CatalogVariant $variant, FamilyMatch $familyMatch, array $variantDifferences): CatalogMatch
    {
        $this->builder->activate($family);
        $this->builder->activate($variant);

        return $this->store($observation, $variant->id, FamilyMatch::HIGH, [...$familyMatch->derived, 'family' => $familyMatch->differences, 'variant' => $variantDifferences]);
    }

    private function familyInput(CatalogProduct $family): array
    {
        return [
            ...$family->only(['brand', 'generic_name', 'strength', 'dosage_form']),
            'barcodes' => $family->variants->pluck('barcode')->filter()->values()->all(),
            'nafdac_numbers' => $family->variants->pluck('nafdac_number')->filter()->values()->all(),
        ];
    }

    private function promote(FamilyMatch $result, bool $exactKey): FamilyMatch
    {
        $exact = $exactKey && $result->confidence !== FamilyMatch::CONFLICT;

        return $exact ? new FamilyMatch(FamilyMatch::HIGH, $result->differences, $result->derived) : $result;
    }

    private function store(CatalogObservation $observation, ?string $variantId, string $confidence, array $differences): CatalogMatch
    {
        return CatalogMatch::updateOrCreate(
            ['observation_id' => $observation->id],
            ['variant_id' => $variantId, 'confidence' => $confidence, 'differences' => $differences],
        );
    }

    private function keepRemoved(CatalogObservation $observation): CatalogMatch
    {
        $match = CatalogMatch::find($observation->id);
        if ($match === null) {
            return new CatalogMatch(['observation_id' => $observation->id, 'variant_id' => null, 'confidence' => FamilyMatch::NONE]);
        }
        $survivor = CatalogSurvivor::variant($match->variant_id);
        if ($match->variant_id !== null && $survivor?->id !== $match->variant_id) {
            $match->update(['variant_id' => $survivor?->id]);
        }

        return $match;
    }

    private function archiveOrphans(): void
    {
        $referenced = $this->decisions->referencedIds();
        $unreferenced = fn (Collection $rows) => $rows->pluck('id')->reject(fn (string $id) => isset($referenced[$id]))->all();

        CatalogVariant::where('origin', 'auto')->where('status', 'active')->whereNull('merged_into_id')
            ->whereNotExists(fn ($q) => $q->select(DB::raw(1))->from('catalog_matches')->whereColumn('catalog_matches.variant_id', 'catalog_variants.id'))
            ->chunkById(self::CHUNK, fn (Collection $rows) => CatalogVariant::whereIn('id', $unreferenced($rows))->update(['status' => 'archived']));

        CatalogProduct::where('origin', 'auto')->where('status', 'active')->whereNull('merged_into_id')
            ->whereNotExists(fn ($q) => $q->select(DB::raw(1))->from('catalog_variants')->whereColumn('catalog_variants.catalog_product_id', 'catalog_products.id')->where('catalog_variants.status', 'active'))
            ->chunkById(self::CHUNK, fn (Collection $rows) => CatalogProduct::whereIn('id', $unreferenced($rows))->update(['status' => 'archived']));
    }
}
