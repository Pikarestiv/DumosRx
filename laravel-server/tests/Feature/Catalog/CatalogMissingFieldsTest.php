<?php

namespace Tests\Feature\Catalog;

use App\Models\Catalog\CatalogMatch;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\Concerns\BuildsCatalogEntries;
use Tests\TestCase;

class CatalogMissingFieldsTest extends TestCase
{
    use BuildsCatalogEntries;
    use RefreshDatabase;

    private const BLANK = ['generic_name' => null, 'strength' => null, 'dosage_form' => null, 'pack_size' => null, 'barcode' => null, 'nafdac_number' => null, 'manufacturer' => null];

    protected function setUp(): void
    {
        parent::setUp();
        Sanctum::actingAs(User::create(['first_name' => 'S', 'last_name' => 'A', 'email' => 'sa@dumosrx.com', 'password' => bcrypt('x'), 'role' => 'super_admin']));
    }

    public function test_a_blank_store_product_shows_no_differences_and_lists_its_missing_fields(): void
    {
        $family = $this->family();
        $this->variant($family);
        $blank = $this->observe('blank', ['name' => 'Panadol', ...self::BLANK]);

        $match = $this->matcher()->matchObservation($blank);

        $this->assertSame('possible', $match->confidence);
        $this->assertSame(['strength_missing', 'dosage_form_missing', 'generic_name_missing'], $match->differences['family']);
        $row = $this->getJson('/api/v1/admin/catalog/possible-matches')->assertOk()->json('matches.data.0');
        $this->assertSame(['Panadol', [], ['strength', 'dosage_form', 'generic_name']], [$row['name'], $row['differing_fields'], $row['missing_fields']]);
        $this->assertSame(['strength_missing', 'dosage_form_missing', 'generic_name_missing'], CatalogMatch::find($blank->id)->differences['family']);
    }

    public function test_store_differences_keep_real_conflicts_and_drop_rows_that_only_miss_fields(): void
    {
        $family = $this->family();
        $variant = $this->variant($family);
        $onlyMissing = $this->observe('missing', self::BLANK);
        $conflicting = $this->observe('conflict', ['name' => 'Panadol 500', 'manufacturer' => 'Emzor']);
        CatalogMatch::create(['observation_id' => $onlyMissing->id, 'variant_id' => $variant->id, 'confidence' => 'high', 'differences' => ['family' => ['strength_missing', 'generic_name_missing'], 'variant' => ['pack_size_missing', 'barcode_missing', 'nafdac_number_missing']]]);
        CatalogMatch::create(['observation_id' => $conflicting->id, 'variant_id' => $variant->id, 'confidence' => 'high', 'differences' => ['family' => ['generic_name_missing', 'manufacturer', 'name'], 'variant' => ['barcode_missing', 'split']]]);

        $rows = $this->getJson("/api/v1/admin/catalog/families/{$family->id}")->assertOk()->json('store_differences');

        $this->assertCount(1, $rows);
        $this->assertSame([$this->storeId('conflict'), ['manufacturer', 'name'], ['generic_name', 'barcode']], [$rows[0]['store_id'], $rows[0]['differing_fields'], $rows[0]['missing_fields']]);
    }
}
