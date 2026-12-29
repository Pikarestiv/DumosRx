<?php

namespace Tests\Feature\Catalog;

use App\Models\Catalog\CatalogFieldValue;
use App\Models\Catalog\CatalogImport;
use App\Models\Catalog\CatalogProduct;
use App\Models\Catalog\CatalogVariant;
use App\Models\NafdacProduct;
use App\Services\Catalog\CatalogIdentityKey;
use App\Services\Catalog\CatalogImportService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Schema;
use Symfony\Component\Process\Process;
use Tests\Concerns\AssertsStoreTablesUntouched;
use Tests\TestCase;

class CatalogImportTest extends TestCase
{
    use AssertsStoreTablesUntouched;
    use RefreshDatabase;

    private string $seedPath;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seedPath = tempnam(sys_get_temp_dir(), 'seed');
        $this->writeSeed([
            ['name' => 'Panadol', 'generic_name' => 'Paracetamol', 'strength' => '500mg', 'dosage_form' => 'Tablet', 'manufacturer' => 'GSK'],
            ['name' => 'Panadol', 'generic_name' => 'Paracetamol', 'strength' => '500mg', 'dosage_form' => 'Tablet', 'manufacturer' => 'GSK'],
            ['name' => 'Ibu', 'generic_name' => null, 'strength' => null, 'dosage_form' => null, 'manufacturer' => null],
        ]);
    }

    protected function tearDown(): void
    {
        @unlink($this->seedPath);
        parent::tearDown();
    }

    private function writeSeed(array $products): void
    {
        file_put_contents($this->seedPath, json_encode(['header' => [], 'products' => $products]));
    }

    private function service(): CatalogImportService
    {
        return app(CatalogImportService::class);
    }

    private function nafdac(int $id, array $overrides = []): NafdacProduct
    {
        return NafdacProduct::create($overrides + [
            'greenbook_product_id' => $id, 'product_name' => 'Amoxil', 'normalized_name' => 'amoxil',
            'registration_number' => 'A4-1000', 'normalized_nrn' => 'A41000', 'strength' => '250mg',
            'dosage_form' => 'Capsule', 'pack_size' => '10x10', 'active_ingredients' => 'Amoxicillin',
            'manufacturer_name' => 'Beecham', 'catalog_version' => 1,
        ]);
    }

    public function test_suggestions_import_is_idempotent(): void
    {
        $first = $this->service()->importSuggestions($this->seedPath);

        $this->assertSame(2, CatalogProduct::count());
        $this->assertSame(2, CatalogVariant::count());
        $this->assertSame('import', CatalogProduct::first()->origin);
        $this->assertSame(
            CatalogIdentityKey::family(['name' => 'Panadol', 'generic_name' => 'Paracetamol', 'strength' => '500mg', 'dosage_form' => 'Tablet']),
            CatalogProduct::where('brand', 'Panadol')->value('identity_key'),
        );
        $this->assertSame(4, $first->rows()->count());
        $fieldCount = CatalogFieldValue::count();

        $second = $this->service()->importSuggestions($this->seedPath);

        $this->assertSame(0, $second->rows()->count());
        $this->assertSame(2, CatalogProduct::count());
        $this->assertSame(2, CatalogVariant::count());
        $this->assertSame($fieldCount, CatalogFieldValue::count());
    }

    public function test_committed_seed_header_matches_current_suggestions_source(): void
    {
        $seed = json_decode(file_get_contents(database_path('seeders/data/suggestions.json')), true);
        $source = base_path('../client/lib/constants/suggestions.ts');

        $this->assertSame(hash_file('sha256', $source), $seed['header']['source_sha256']);
        $this->assertSame(count($seed['products']), $seed['header']['count']);
        $this->assertSame($seed['products'], collect($seed['products'])->sortBy(fn ($p) => json_encode($p))->values()->all());
    }

    public function test_nafdac_import_accepts_long_pack_size_and_strength(): void
    {
        $this->nafdac(21, ['pack_size' => str_repeat('p', 150), 'strength' => str_repeat('1', 150)]);

        $this->service()->importNafdac();

        $this->assertSame(str_repeat('p', 150), CatalogVariant::sole()->pack_size);
        $this->assertSame(str_repeat('1', 150), CatalogProduct::sole()->strength);
    }

    public function test_nafdac_import_references_not_copies(): void
    {
        $this->nafdac(11);
        $this->nafdac(12, ['registration_number' => 'A4-2000', 'normalized_nrn' => 'A42000', 'pack_size' => '20x10']);
        $before = NafdacProduct::count();

        $import = $this->service()->importNafdac();

        $this->assertSame(1, CatalogProduct::count());
        $this->assertEqualsCanonicalizing(['11', '12'], CatalogVariant::pluck('greenbook_product_id')->all());
        $this->assertSame($before, NafdacProduct::count());
        $this->assertSame(3, $import->rows()->count());
        $this->assertSame(0, $this->service()->importNafdac()->rows()->count());
    }

    public function test_nafdac_values_resolve_through_greenbook_id_without_copy(): void
    {
        $this->nafdac(11);
        $this->service()->importNafdac();

        $copied = ['normalized_nrn', 'normalized_name', 'registration_number', 'atc_code', 'applicant_name', 'marketing_category', 'route', 'catalog_version', 'product_name'];
        foreach (['catalog_products', 'catalog_variants', 'catalog_field_values'] as $table) {
            $this->assertSame([], array_intersect($copied, Schema::getColumnListing($table)), $table);
        }

        $variant = CatalogVariant::firstOrFail();
        $resolved = NafdacProduct::query()
            ->joinSub(CatalogVariant::query()->select('greenbook_product_id as gid'), 'v', 'v.gid', '=', 'nafdac_products.greenbook_product_id')
            ->firstOrFail();
        $this->assertSame((int) $variant->greenbook_product_id, $resolved->greenbook_product_id);
        $this->assertSame('Beecham', $resolved->manufacturer_name);
        $this->assertSame('A4-1000', $resolved->registration_number);
        $this->assertSame($resolved->registration_number, $variant->nafdac_number);
        $this->assertSame('11', CatalogFieldValue::where('source', 'NAFDAC')->where('field', 'brand')->value('source_ref'));
    }

    public function test_strength_far_above_family_median_is_flagged(): void
    {
        $this->writeSeed([
            ['name' => 'Zed', 'generic_name' => 'Zedine', 'strength' => '10mg', 'dosage_form' => 'Tablet', 'manufacturer' => null],
            ['name' => 'Zed', 'generic_name' => 'Zedine', 'strength' => '20mg', 'dosage_form' => 'Tablet', 'manufacturer' => null],
            ['name' => 'Zed', 'generic_name' => 'Zedine', 'strength' => '5000mg', 'dosage_form' => 'Tablet', 'manufacturer' => null],
        ]);

        $this->service()->importSuggestions($this->seedPath);

        $flagged = CatalogFieldValue::where('field', 'strength')->whereNotNull('source_ref')->pluck('value')->all();
        $this->assertSame(['5000mg'], $flagged);
        $this->assertSame(2, CatalogFieldValue::where('field', 'strength')->whereNull('source_ref')->count());
    }

    public function test_undo_restores_prior_state(): void
    {
        $existing = CatalogProduct::create([
            'brand' => 'Panadol', 'generic_name' => 'Paracetamol', 'strength' => '500mg', 'dosage_form' => 'Tablet',
            'identity_key' => CatalogIdentityKey::family(['brand' => 'Panadol', 'generic_name' => 'Paracetamol', 'strength' => '500mg', 'dosage_form' => 'Tablet']),
        ]);
        $import = $this->service()->importSuggestions($this->seedPath);

        $this->assertSame('GSK', $existing->fresh()->manufacturer);
        $this->assertSame(2, CatalogProduct::count());

        $this->service()->undo($import);

        $this->assertSame([$existing->id], CatalogProduct::pluck('id')->all());
        $this->assertNull($existing->fresh()->manufacturer);
        $this->assertSame(0, CatalogVariant::count());
        $this->assertSame(0, CatalogFieldValue::count());
        $this->assertNotNull($import->fresh()->reverted_at);
        $this->assertSame('reverted', $import->fresh()->status);
    }

    public function test_undo_twice_is_refused(): void
    {
        $import = $this->service()->importSuggestions($this->seedPath);
        $this->service()->undo($import);

        $this->expectException(\InvalidArgumentException::class);
        $this->service()->undo($import->fresh());
    }

    public function test_never_overwrites_you_values(): void
    {
        $existing = CatalogProduct::create([
            'brand' => 'Panadol', 'generic_name' => 'Paracetamol', 'strength' => '500mg', 'dosage_form' => 'Tablet',
            'identity_key' => CatalogIdentityKey::family(['brand' => 'Panadol', 'generic_name' => 'Paracetamol', 'strength' => '500mg', 'dosage_form' => 'Tablet']),
        ]);
        CatalogFieldValue::create(['owner_type' => 'product', 'owner_id' => $existing->id, 'field' => 'manufacturer', 'value' => 'Mine', 'source' => 'You']);

        $import = $this->service()->importSuggestions($this->seedPath);

        $this->assertNull($existing->fresh()->manufacturer);
        $this->assertSame(['Mine'], CatalogFieldValue::where(['owner_id' => $existing->id, 'field' => 'manufacturer'])->pluck('value')->all());

        $this->service()->undo($import);
        $this->assertSame(['Mine'], CatalogFieldValue::where(['owner_id' => $existing->id, 'field' => 'manufacturer'])->pluck('value')->all());
    }

    public function test_undo_keeps_a_created_family_the_user_has_since_edited(): void
    {
        $import = $this->service()->importSuggestions($this->seedPath);
        $family = CatalogProduct::where('brand', 'Panadol')->firstOrFail();
        CatalogFieldValue::create(['owner_type' => 'product', 'owner_id' => $family->id, 'field' => 'category', 'value' => 'Pain', 'source' => 'You']);

        $this->service()->undo($import);

        $this->assertNotNull($family->fresh());
        $this->assertSame(['category'], CatalogFieldValue::where('owner_id', $family->id)->pluck('field')->all());
        $this->assertNull(CatalogProduct::where('brand', 'Ibu')->first());
    }

    public function test_import_and_undo_do_not_touch_store_tables(): void
    {
        $this->nafdac(11);

        $this->assertStoreTablesUntouched(function (): void {
            $suggestions = $this->service()->importSuggestions($this->seedPath);
            $nafdac = $this->service()->importNafdac();
            $this->service()->undo($nafdac);
            $this->service()->undo($suggestions);
        });
    }

    public function test_command_refuses_in_production_unless_enabled(): void
    {
        $this->app['env'] = 'production';
        config(['catalog.refresh_enabled' => false]);

        $this->artisan('catalog:import', ['source' => 'suggestions', '--path' => $this->seedPath])->assertFailed();
        $this->assertSame(0, CatalogProduct::count());

        config(['catalog.refresh_enabled' => true]);
        $this->artisan('catalog:import', ['source' => 'suggestions', '--path' => $this->seedPath])->assertSuccessful();
        $this->assertSame(2, CatalogProduct::count());
    }

    public function test_export_script_is_deterministic_and_leaves_suggestions_ts_unchanged(): void
    {
        $client = base_path('../client');
        if (! is_file($client.'/node_modules/.bin/tsx')) {
            $this->markTestSkipped('client dependencies are not installed; the client CI job runs the export check.');
        }
        $source = $client.'/lib/constants/suggestions.ts';
        $hashBefore = hash_file('sha256', $source);
        $outputs = [];

        foreach ([1, 2] as $run) {
            $out = tempnam(sys_get_temp_dir(), 'export');
            $process = new Process(['npx', 'tsx', 'scripts/export-suggestions-seed.ts', $out], $client);
            $process->setTimeout(120)->run();
            $this->assertTrue($process->isSuccessful(), $process->getErrorOutput());
            $outputs[] = (string) file_get_contents($out);
            @unlink($out);
        }

        $this->assertNotSame('', $outputs[0]);
        $this->assertSame($outputs[0], $outputs[1]);
        $this->assertSame(file_get_contents(database_path('seeders/data/suggestions.json')), $outputs[0]);
        $this->assertSame($hashBefore, hash_file('sha256', $source));
    }

    public function test_undoing_the_first_import_keeps_a_family_other_imports_built_on(): void
    {
        $this->nafdac(11, ['product_name' => 'Panadol', 'active_ingredients' => 'Paracetamol', 'strength' => '500mg', 'dosage_form' => 'Tablet', 'manufacturer_name' => 'GSK']);
        $first = $this->service()->importSuggestions($this->seedPath);
        $this->service()->importNafdac();
        $family = CatalogProduct::where('brand', 'Panadol')->firstOrFail();
        $nafdacValues = CatalogFieldValue::where(['owner_id' => $family->id, 'source' => 'NAFDAC'])->count();
        $this->assertGreaterThan(0, $nafdacValues);

        $this->service()->undo($first);

        $this->assertNotNull($family->fresh());
        $this->assertSame($nafdacValues, CatalogFieldValue::where(['owner_id' => $family->id, 'source' => 'NAFDAC'])->count());
        $this->assertSame(0, CatalogFieldValue::where(['owner_id' => $family->id, 'source' => 'Suggestions'])->count());
        $this->assertNull(CatalogProduct::where('brand', 'Ibu')->first());
    }

    public function test_undo_does_not_reset_a_column_behind_a_surviving_you_value(): void
    {
        $existing = CatalogProduct::create([
            'brand' => 'Panadol', 'generic_name' => 'Paracetamol', 'strength' => '500mg', 'dosage_form' => 'Tablet',
            'identity_key' => CatalogIdentityKey::family(['brand' => 'Panadol', 'generic_name' => 'Paracetamol', 'strength' => '500mg', 'dosage_form' => 'Tablet']),
        ]);
        $import = $this->service()->importSuggestions($this->seedPath);
        $existing->update(['manufacturer' => 'Mine']);
        CatalogFieldValue::create(['owner_type' => 'product', 'owner_id' => $existing->id, 'field' => 'manufacturer', 'value' => 'Mine', 'source' => 'You']);

        $this->service()->undo($import);

        $this->assertSame('Mine', $existing->fresh()->manufacturer);
        $this->assertSame(['Mine'], CatalogFieldValue::where(['owner_id' => $existing->id, 'field' => 'manufacturer'])->pluck('value')->all());
    }

    public function test_nafdac_on_a_suggestions_family_records_provenance_without_overwriting(): void
    {
        $this->nafdac(11, ['product_name' => 'Panadol', 'active_ingredients' => 'Paracetamol', 'strength' => '500mg', 'dosage_form' => 'Tablet', 'manufacturer_name' => 'Other Co']);
        $this->service()->importSuggestions($this->seedPath);
        $suggestionValues = CatalogFieldValue::where('source', 'Suggestions')->count();

        $nafdac = $this->service()->importNafdac();

        $family = CatalogProduct::where('brand', 'Panadol')->firstOrFail();
        $this->assertSame(1, CatalogProduct::where('brand', 'Panadol')->count());
        $this->assertSame('GSK', $family->manufacturer);
        $provenance = CatalogFieldValue::where(['owner_id' => $family->id, 'source' => 'NAFDAC'])->pluck('source_ref', 'field')->all();
        $this->assertSame(['brand', 'dosage_form', 'generic_name', 'manufacturer', 'strength'], collect($provenance)->keys()->sort()->values()->all());
        $this->assertSame(['11'], array_values(array_unique($provenance)));
        $this->assertSame(0, $this->service()->importNafdac()->rows()->count());

        $this->service()->undo($nafdac);

        $this->assertSame(0, CatalogFieldValue::where('source', 'NAFDAC')->count());
        $this->assertSame($suggestionValues, CatalogFieldValue::where('source', 'Suggestions')->count());
        $this->assertSame('GSK', $family->fresh()->manufacturer);
        $this->assertSame(0, CatalogVariant::whereNotNull('greenbook_product_id')->count());
    }

    public function test_a_failure_mid_import_marks_it_failed_and_leaves_only_undoable_rows(): void
    {
        $this->writeSeed([
            ['name' => 'Panadol', 'generic_name' => null, 'strength' => null, 'dosage_form' => null, 'manufacturer' => null],
            ['name' => 'Boom', 'generic_name' => null, 'strength' => null, 'dosage_form' => null, 'manufacturer' => null],
        ]);
        CatalogProduct::creating(fn (CatalogProduct $p) => $p->brand === 'Boom' ? throw new \RuntimeException('boom') : null);

        try {
            $this->service()->importSuggestions($this->seedPath);
            $this->fail('Expected failure.');
        } catch (\RuntimeException) {
        }

        $import = CatalogImport::firstOrFail();
        $this->assertSame('failed', $import->status);
        $this->assertSame(1, CatalogProduct::count());
        $this->assertSame(2, $import->rows()->count());

        $this->service()->undo($import);

        $this->assertSame(0, CatalogProduct::count());
        $this->assertSame(0, CatalogVariant::count());
        $this->assertSame(0, CatalogFieldValue::count());
    }

    public function test_command_undoes_an_import_and_rejects_bad_input(): void
    {
        $import = $this->service()->importSuggestions($this->seedPath);

        $this->artisan('catalog:import', ['source' => 'undo', '--import' => $import->id])->assertSuccessful();
        $this->assertSame(0, CatalogProduct::count());

        $this->artisan('catalog:import', ['source' => 'undo'])->assertFailed();
        $this->artisan('catalog:import', ['source' => 'undo', '--import' => 'missing'])->assertFailed();
        $this->artisan('catalog:import', ['source' => 'bogus'])->assertFailed();
    }
}
