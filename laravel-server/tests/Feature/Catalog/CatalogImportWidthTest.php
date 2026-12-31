<?php

namespace Tests\Feature\Catalog;

use App\Models\Catalog\CatalogProduct;
use App\Models\NafdacProduct;
use App\Services\Catalog\CatalogImportService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Tests\TestCase;

class CatalogImportWidthTest extends TestCase
{
    use RefreshDatabase;

    public function test_long_nafdac_active_ingredients_are_stored_in_full(): void
    {
        $ingredients = substr(str_repeat('Paracetamol 500mg, ', 100), 0, 1500);
        $this->nafdac(['active_ingredients' => $ingredients]);

        app(CatalogImportService::class)->importNafdac();

        $this->assertSame($ingredients, CatalogProduct::query()->firstOrFail()->generic_name);
    }

    public function test_family_generic_name_column_is_declared_as_text(): void
    {
        $source = file_get_contents(database_path('migrations/2026_12_24_000001_create_catalog_tables.php'));

        $this->assertMatchesRegularExpression('/\$table->text\(\'generic_name\'\)->nullable\(\);/', $source);
    }

    public function test_a_cache_failure_does_not_fail_a_completed_import(): void
    {
        $this->nafdac();
        Cache::shouldReceive('forever')->andThrow(new \RuntimeException('cache down'));

        $import = app(CatalogImportService::class)->importNafdac();

        $this->assertSame('completed', $import->fresh()->status);
    }

    private function nafdac(array $overrides = []): NafdacProduct
    {
        return NafdacProduct::create($overrides + [
            'greenbook_product_id' => 1, 'product_name' => 'Combo', 'normalized_name' => 'combo',
            'registration_number' => 'A4-1000', 'normalized_nrn' => 'A41000', 'strength' => '500mg',
            'dosage_form' => 'Tablet', 'pack_size' => '10x10', 'active_ingredients' => 'Paracetamol',
            'manufacturer_name' => 'GSK', 'catalog_version' => 1,
        ]);
    }
}
