<?php

namespace Tests\Feature\Catalog;

use App\Models\Catalog\CatalogObservation;
use App\Models\Catalog\CatalogProduct;
use App\Models\Catalog\CatalogVariant;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

class CatalogSchemaTest extends TestCase
{
    use RefreshDatabase;

    private function observation(array $overrides = []): array
    {
        return array_merge([
            'store_id' => 'store-1',
            'store_product_id' => 'sp-1',
            'name' => 'Paracetamol 500mg',
            'fingerprint' => str_repeat('a', 64),
            'observed_at' => now(),
        ], $overrides);
    }

    public function test_catalog_tables_exist_with_unique_observation_key(): void
    {
        $expected = [
            'catalog_products' => ['brand', 'generic_name', 'strength', 'dosage_form', 'category', 'manufacturer', 'status', 'merged_into_id', 'identity_key', 'origin'],
            'catalog_variants' => ['catalog_product_id', 'pack_size', 'barcode', 'nafdac_number', 'greenbook_product_id', 'status', 'merged_into_id', 'identity_key', 'origin'],
            'catalog_observations' => ['store_id', 'store_product_id', 'name', 'generic_name', 'strength', 'dosage_form', 'pack_size', 'barcode', 'nafdac_number', 'manufacturer', 'fingerprint', 'removed_at', 'observed_at'],
            'catalog_matches' => ['observation_id', 'variant_id', 'confidence', 'differences'],
            'catalog_decisions' => ['type', 'target', 'actor_id', 'reverted_at'],
            'catalog_field_values' => ['owner_type', 'owner_id', 'field', 'value', 'source', 'source_ref'],
            'catalog_imports' => ['source', 'status', 'reverted_at'],
            'catalog_import_rows' => ['import_id', 'owner_type', 'owner_id', 'action', 'before'],
            'catalog_refresh_state' => ['store_id', 'watermark_at', 'last_reconciled_at'],
        ];

        foreach ($expected as $table => $columns) {
            $this->assertTrue(Schema::hasColumns($table, $columns), "$table is missing columns");
        }

        CatalogObservation::create($this->observation());
        CatalogObservation::create($this->observation(['store_product_id' => 'sp-2']));
        CatalogObservation::create($this->observation(['store_id' => 'store-2']));

        $this->expectException(QueryException::class);
        CatalogObservation::create($this->observation());
    }

    public function test_migration_declares_widths_matching_store_and_nafdac_sources(): void
    {
        $migration = (string) file_get_contents(database_path('migrations/2026_12_24_000001_create_catalog_tables.php'));

        $this->assertSame(10, preg_match_all("/string\\('(strength|dosage_form|pack_size|barcode|nafdac_number)', 255\\)/", $migration));
        $this->assertStringContainsString("text('source_ref')", $migration);
        $this->assertStringContainsString("text('value')", $migration);
    }

    public function test_identity_key_is_unique_per_family_and_variant(): void
    {
        $family = CatalogProduct::create(['generic_name' => 'Paracetamol', 'identity_key' => str_repeat('b', 64)]);
        $variant = CatalogVariant::create(['catalog_product_id' => $family->id, 'identity_key' => str_repeat('c', 64)]);

        $this->assertSame($family->id, $variant->family->id);
        $this->assertSame([$variant->id], $family->variants->pluck('id')->all());
        $this->assertSame('active', $family->fresh()->status);
        $this->assertSame('auto', $family->fresh()->origin);

        $this->expectException(QueryException::class);
        CatalogProduct::create(['generic_name' => 'Other', 'identity_key' => str_repeat('b', 64)]);
    }
}
