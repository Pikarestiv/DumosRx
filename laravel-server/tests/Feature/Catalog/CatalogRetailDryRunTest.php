<?php

namespace Tests\Feature\Catalog;

use App\Models\Catalog\CatalogMatch;
use App\Models\Catalog\CatalogObservation;
use App\Models\Catalog\CatalogProduct;
use App\Models\Store;
use App\Models\User;
use App\Services\Catalog\CatalogMissingCounts;
use App\Services\Catalog\CatalogRetailDryRun;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Tests\Concerns\AssertsStoreTablesUntouched;
use Tests\Concerns\BuildsCatalogEntries;
use Tests\TestCase;

class CatalogRetailDryRunTest extends TestCase
{
    use AssertsStoreTablesUntouched;
    use BuildsCatalogEntries {
        family as baseFamily;
    }
    use RefreshDatabase;

    private const CATALOG_TABLES = ['catalog_products', 'catalog_variants', 'catalog_decisions', 'catalog_field_values', 'catalog_imports', 'catalog_import_rows', 'catalog_observations', 'catalog_matches', 'catalog_refresh_state', 'catalog_runs'];

    private const BLANK = ['generic_name' => null, 'strength' => null, 'dosage_form' => null, 'pack_size' => null, 'manufacturer' => null];

    private CatalogObservation $coke;

    protected function setUp(): void
    {
        parent::setUp();
        $owner = User::create(['first_name' => 'O', 'last_name' => 'A', 'email' => 'o@dumosrx.com', 'password' => bcrypt('x'), 'role' => 'store_owner']);
        $this->storeIds['shop'] = Store::create(['user_id' => $owner->id, 'name' => 'Corner Shop', 'store_slug' => 'corner', 'device_id' => 'WEB-corner'])->id;
        $this->world();
    }

    protected function family(array $fields = [], string $origin = 'import'): CatalogProduct
    {
        return $this->baseFamily($fields + ['generic_name' => null, 'strength' => null, 'dosage_form' => null], $origin);
    }

    private function possible(array $fields, string $confidence = 'possible'): CatalogObservation
    {
        $observation = $this->observe($fields['store'] ?? 'shop', array_diff_key($fields, ['store' => true]) + self::BLANK);
        CatalogMatch::create(['observation_id' => $observation->id, 'variant_id' => null, 'confidence' => $confidence, 'differences' => ['family' => ['strength_missing']]]);

        return $observation;
    }

    private function world(): void
    {
        $this->variant($this->family(['brand' => 'Coke Plastic']), ['pack_size' => '35cl']);
        $this->coke = $this->possible(['name' => 'coke  plastic', 'generic_name' => 'Soft drink', 'pack_size' => '50cl']);
        $this->possible(['name' => 'Coke Plastic Big']);
        $this->possible(['name' => 'Biogenic tea tabs']);
        $this->possible(['name' => 'Nasco Vitamin C 100mg']);
        $this->variant($this->family(['brand' => 'Top Biscuit']));
        $this->variant($this->family(['brand' => 'TOP BISCUIT', 'generic_name' => 'Biscuit']));
        $this->possible(['name' => 'top biscuit']);
        $this->variant($this->family(['brand' => 'Golden Morn', 'dosage_form' => 'Sachet']));
        $this->possible(['name' => 'golden morn']);
        $this->variant($this->family(['brand' => 'Lucozade']), ['barcode' => '6150123456797']);
        $this->possible(['name' => 'lucozade', 'barcode' => '6150123456780']);
        $this->variant($this->family(['brand' => 'Peak Milk', 'manufacturer' => 'FrieslandCampina']));
        $this->possible(['name' => 'peak milk', 'manufacturer' => 'Nestle']);
        $milo = $this->variant($this->family(['brand' => 'Milo']));
        $this->decide('different', ['a' => ['observation' => $this->key($this->possible(['name' => 'milo']))], 'b' => ['variant_id' => $milo->id]]);
        $this->possible(['name' => 'coke plastic', 'removed_at' => now()]);
        $this->possible(['name' => 'coke plastic', 'store' => 'other'], 'conflict');
        $this->possible(['name' => 'coke plastic', 'store' => 'third'], 'none');
    }

    private function catalogSnapshot(): array
    {
        return collect(self::CATALOG_TABLES)->mapWithKeys(fn (string $table) => [$table => md5(serialize(DB::table($table)->get()->map(fn ($row) => (array) $row)->sortBy(fn ($row) => serialize($row))->values()->all()))])->all();
    }

    public function test_the_dry_run_counts_every_outcome_with_samples(): void
    {
        $result = app(CatalogRetailDryRun::class)->run();

        $this->assertSame([9, 7, 1, 8], [$result['total_possible'], $result['eligible'], $result['would_group'], $result['would_stay_possible']]);
        $this->assertSame([
            'observation_has_strength_or_form' => 2, 'name_differs' => 1, 'candidate_has_strength_or_form' => 1,
            'ambiguous_candidates' => 1, 'identifier_conflict' => 1, 'manufacturer_conflict' => 1, 'decision' => 1,
        ], $result['reasons']);
        $this->assertSame([['observation_id' => $this->coke->id, 'store_name' => 'Corner Shop', 'observation_name' => 'coke  plastic', 'candidate_family_name' => 'Coke Plastic']], $result['samples']['would_group']);
        $names = fn (string $outcome) => array_map(fn (array $row) => [$row['observation_name'], $row['candidate_family_name']], $result['samples'][$outcome]);
        $this->assertSame([['Coke Plastic Big', 'Coke Plastic']], $names('name_differs'));
        $this->assertEqualsCanonicalizing([['Biogenic tea tabs', null], ['Nasco Vitamin C 100mg', null]], $names('observation_has_strength_or_form'));
        $this->assertSame([['top biscuit', 'Top Biscuit']], $names('ambiguous_candidates'));
        $this->assertSame([['golden morn', 'Golden Morn']], $names('candidate_has_strength_or_form'));
        $this->assertSame([['lucozade', 'Lucozade']], $names('identifier_conflict'));
        $this->assertSame([['peak milk', 'Peak Milk']], $names('manufacturer_conflict'));
        $this->assertSame([['milo', 'Milo']], $names('decision'));
        $this->assertCount(1, app(CatalogRetailDryRun::class)->run(1)['samples']['observation_has_strength_or_form']);
    }

    public function test_it_reports_groupings_while_retail_matching_is_disabled_and_never_groups(): void
    {
        $this->assertFalse(config('catalog.retail_matching_enabled'));

        $this->assertSame(1, app(CatalogRetailDryRun::class)->run()['would_group']);

        $this->assertSame(['possible', null], [CatalogMatch::find($this->coke->id)->confidence, CatalogMatch::find($this->coke->id)->variant_id]);
    }

    public function test_the_command_only_selects_and_writes_nothing(): void
    {
        $catalog = $this->catalogSnapshot();
        $statements = [];
        DB::listen(function ($query) use (&$statements) {
            $statements[] = $query->sql;
        });

        $this->assertStoreTablesUntouched(function () {
            $this->assertSame(0, Artisan::call('catalog:retail-dry-run', ['--json' => true, '--limit' => 2]));
            $this->artisan('catalog:retail-dry-run')->expectsOutputToContain('Would group')->assertSuccessful();
        });

        $this->assertSame($catalog, $this->catalogSnapshot());
        $this->assertNull(Cache::get(CatalogMissingCounts::CACHE_KEY));
        $this->assertNotSame([], $statements);
        foreach ($statements as $sql) {
            $this->assertMatchesRegularExpression('/^\s*select\s/i', $sql);
        }
    }

    public function test_the_json_output_has_the_counts_reasons_and_samples(): void
    {
        Artisan::call('catalog:retail-dry-run', ['--json' => true, '--limit' => 2]);
        $output = json_decode(Artisan::output(), true, flags: JSON_THROW_ON_ERROR);

        $this->assertSame(['total_possible', 'eligible', 'would_group', 'would_stay_possible', 'reasons', 'samples'], array_keys($output));
        $this->assertSame(['would_group', 'observation_has_strength_or_form', 'name_differs', 'candidate_has_strength_or_form', 'ambiguous_candidates', 'identifier_conflict', 'manufacturer_conflict', 'decision'], array_keys($output['samples']));
        $this->assertSame(['observation_id', 'store_name', 'observation_name', 'candidate_family_name'], array_keys($output['samples']['would_group'][0]));
        $this->assertSame(9, $output['total_possible']);
    }

    public function test_chunked_reading_is_bounded_and_gives_the_same_result(): void
    {
        $statements = [];
        DB::listen(function ($query) use (&$statements) {
            $statements[] = $query->sql;
        });

        $chunked = app(CatalogRetailDryRun::class)->run(25, 2);

        $pages = array_values(array_filter($statements, fn (string $sql) => str_contains($sql, 'from "catalog_matches" as "m"')));
        $this->assertCount(5, $pages);
        foreach ($pages as $sql) {
            $this->assertStringContainsString('limit 2', $sql);
        }
        $this->assertSame(app(CatalogRetailDryRun::class)->run(25), $chunked);
    }
}
