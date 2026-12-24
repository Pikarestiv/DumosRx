<?php

namespace Tests\Feature\Catalog;

use App\Models\Catalog\CatalogMatch;
use App\Models\Catalog\CatalogObservation;
use App\Models\Catalog\CatalogProduct;
use App\Services\Catalog\CatalogCandidateFinder;
use App\Services\Catalog\CatalogMergeService;
use App\Services\Catalog\CatalogPossibleMatches;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Concerns\AssertsStoreTablesUntouched;
use Tests\Concerns\BuildsCatalogEntries;
use Tests\TestCase;

class CatalogNameHintMatchingTest extends TestCase
{
    use AssertsStoreTablesUntouched;
    use BuildsCatalogEntries;
    use RefreshDatabase;

    private const BLANK = ['generic_name' => null, 'strength' => '', 'dosage_form' => '', 'pack_size' => '', 'manufacturer' => null];

    public function test_name_hints_group_into_the_single_matching_family_without_changing_the_observation(): void
    {
        $nafdac = $this->family(['brand' => 'Atenolol Tablet 50 mg', 'generic_name' => 'Atenolol', 'strength' => '50 mg', 'dosage_form' => 'Tablet']);
        $this->variant($nafdac, ['pack_size' => '28']);
        $this->family(['brand' => 'Atenolol', 'generic_name' => 'Atenolol', 'strength' => '100mg', 'dosage_form' => 'Tablet']);
        $observation = $this->observe('a', ['name' => 'atenolol 50mg tabs', ...self::BLANK]);

        $this->assertStoreTablesUntouched(fn () => $this->matcher()->matchObservation($observation));

        $match = CatalogMatch::find($observation->id);
        $this->assertSame('high', $match->confidence);
        $this->assertSame($nafdac->id, $match->variant->catalog_product_id);
        $this->assertSame(['50mg', 'tablet'], [$match->differences['derived_strength'], $match->differences['derived_form']]);
        $this->assertSame(['', '', ''], [$observation->fresh()->strength, $observation->fresh()->dosage_form, $observation->fresh()->pack_size]);
        $this->assertSame(2, CatalogProduct::count());
    }

    public function test_duplicate_families_that_both_qualify_stay_possible_until_merged(): void
    {
        $suggestion = $this->family(['brand' => 'Atenolol 50mg', 'generic_name' => 'Atenolol', 'strength' => '50mg', 'dosage_form' => 'Tablet']);
        $nafdac = $this->family(['brand' => 'Atenolol Tablet 50 mg', 'generic_name' => 'Atenolol', 'strength' => '50 mg', 'dosage_form' => 'Tablet']);
        $observation = $this->observe('a', ['name' => 'atenolol 50mg tabs', ...self::BLANK]);

        $match = $this->matcher()->matchObservation($observation);

        $this->assertSame(['possible', null], [$match->confidence, $match->variant_id]);
        $this->assertEqualsCanonicalizing([$suggestion->id, $nafdac->id], $match->differences['candidate_family_ids']);

        app(CatalogMergeService::class)->families($suggestion->id, $nafdac->id);
        $match = $this->matcher()->matchObservation($observation);

        $this->assertSame('high', $match->confidence);
        $this->assertSame($nafdac->id, $match->variant->catalog_product_id);
    }

    public function test_name_without_a_form_word_stays_possible_and_shows_the_derived_strength(): void
    {
        $family = $this->family(['brand' => 'Atenolol', 'generic_name' => 'Atenolol', 'strength' => '50mg', 'dosage_form' => 'Tablet']);
        $observation = $this->observe('a', ['name' => 'atenolol 50mg', ...self::BLANK]);

        $match = $this->matcher()->matchObservation($observation);

        $this->assertSame(['possible', [$family->id]], [$match->confidence, $match->differences['candidate_family_ids']]);
        $row = app(CatalogPossibleMatches::class)->paginate(1)->items()[0];
        $this->assertSame([$observation->id, '50mg', null], [$row['observation_id'], $row['derived_strength'], $row['derived_form']]);
    }

    public function test_derived_strength_narrows_candidates_so_the_matching_family_is_not_cut_off(): void
    {
        foreach (range(1, CatalogCandidateFinder::LIMIT + 5) as $i) {
            $this->family(['brand' => 'Atenolol', 'generic_name' => 'Atenolol', 'strength' => ($i + 100).'mg', 'dosage_form' => 'Tablet']);
        }
        $target = $this->family(['brand' => 'Atenolol', 'generic_name' => 'Atenolol', 'strength' => '50mg', 'dosage_form' => 'Tablet']);
        $observation = $this->observe('a', ['name' => 'atenolol 50mg tabs', ...self::BLANK]);

        $match = $this->matcher()->matchObservation($observation);

        $this->assertSame(['high', $target->id], [$match->confidence, $match->variant->catalog_product_id]);
    }

    public function test_decisions_take_precedence_over_name_hints(): void
    {
        $family = $this->family(['brand' => 'Atenolol', 'generic_name' => 'Atenolol', 'strength' => '50mg', 'dosage_form' => 'Tablet']);
        $other = $this->variant($this->family(['brand' => 'Tenormin']), ['pack_size' => '14']);
        $ignored = $this->observe('a', ['name' => 'atenolol 50mg tabs', ...self::BLANK]);
        $placed = $this->observe('b', ['name' => 'atenolol 50mg tabs', ...self::BLANK]);
        $this->decide('ignore', ['observation' => $this->key($ignored)]);
        $this->decide('same', ['observation' => $this->key($placed), 'variant_id' => $other->id]);

        $this->matcher()->rebuild();

        $this->assertSame(['none', null, ['decision' => 'ignore']], [CatalogMatch::find($ignored->id)->confidence, $this->variantOf($ignored), CatalogMatch::find($ignored->id)->differences]);
        $this->assertSame($other->id, $this->variantOf($placed));
        $this->assertSame(0, $family->variants()->count());
    }

    public function test_rebuild_with_name_hints_is_idempotent_and_never_touches_store_tables(): void
    {
        $this->loadStoreNameFixture();

        $this->assertStoreTablesUntouched(function () {
            $this->matcher()->rebuild();
            $first = $this->snapshot();
            $this->matcher()->rebuild();
            $baseline = $this->snapshot();
            $this->assertSame($this->withoutCandidates($first), $this->withoutCandidates($baseline));
            foreach (range(1, 3) as $run) {
                $this->matcher()->rebuild();
                $this->assertSame($baseline, $this->snapshot(), "Rebuild {$run} changed the catalog.");
            }
        });
        $this->assertSame(21, CatalogMatch::whereNotNull('variant_id')->whereHas('variant.family', fn ($q) => $q->where('origin', 'import'))->count());
    }

    public function test_realistic_store_names_match_as_expected_and_adversarial_names_never_join_an_existing_family(): void
    {
        $observations = $this->loadStoreNameFixture();

        $this->matcher()->rebuild();

        $actual = $expected = $adversarialHigh = [];
        foreach ($observations as [$observation, $case]) {
            $match = CatalogMatch::find($observation->id);
            $outcome = $match->variant_id === null ? $match->confidence : ($match->variant->family->origin === 'import' ? 'grouped' : 'new');
            $actual[$case['name']] = $outcome;
            $expected[$case['name']] = $case['expected'];
            if ($case['adversarial'] && $outcome === 'grouped') {
                $adversarialHigh[] = $case['name'];
            }
        }
        $this->assertSame($expected, $actual);
        $this->assertSame([], $adversarialHigh);
    }

    private function withoutCandidates(array $snapshot): array
    {
        $snapshot['matches'] = array_map(fn (array $m) => [...$m, 'differences' => array_diff_key($m['differences'] ?? [], array_flip(['candidate_family_ids', 'candidate_variant_ids']))], $snapshot['matches']);

        return $snapshot;
    }

    /** @return list<array{0: CatalogObservation, 1: array}> */
    private function loadStoreNameFixture(): array
    {
        $fixture = json_decode(file_get_contents(base_path('tests/fixtures/catalog/name-hint-store-names.json')), true, flags: JSON_THROW_ON_ERROR);
        foreach ($fixture['families'] as $fields) {
            $this->variant($this->family($fields), ['pack_size' => '1']);
        }

        return array_map(fn (array $case) => [$this->observe(md5($case['name']), ['name' => $case['name'], ...self::BLANK]), $case], $fixture['observations']);
    }
}
