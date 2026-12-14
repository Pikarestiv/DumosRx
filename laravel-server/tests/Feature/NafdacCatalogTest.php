<?php

namespace Tests\Feature;

use App\Models\NafdacProduct;
use App\Models\User;
use App\Services\Catalog\NafdacCatalogImportService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class NafdacCatalogTest extends TestCase
{
    use RefreshDatabase;

    private User $user;

    protected function setUp(): void
    {
        parent::setUp();
        $this->user = User::create([
            'first_name' => 'Ada',
            'last_name' => 'Pharm',
            'email' => 'ada-nafdac@dumosrx.com',
            'email_verified_at' => now(),
            'password' => bcrypt('password'),
            'role' => 'store_owner',
            'is_active' => true,
        ]);
    }

    public function test_importer_normalizes_nrn_and_bumps_catalog_version_idempotently(): void
    {
        $importer = app(NafdacCatalogImportService::class);

        $first = $importer->importRecords([
            [
                'productId' => 2,
                'productName' => 'AG Spironolactone',
                'registrationNumber' => 'A4-100160',
                'category' => 'Drugs',
                'activeIngredients' => 'Spironolactone',
                'strength' => '25 mg',
                'dosageForm' => 'Tablet',
                'manufacturerName' => 'Alpa Laboratories Limited',
                'status' => 'Active',
            ],
            [
                'productId' => 0,
                'productName' => 'Invalid Row',
                'registrationNumber' => '04-0000',
            ],
        ]);

        $this->assertSame(['imported' => 1, 'unchanged' => 0, 'skipped' => 1, 'version' => 1], $first);
        $row = NafdacProduct::findOrFail(2);
        $this->assertSame('A4100160', $row->normalized_nrn);
        $this->assertSame('ag spironolactone', $row->normalized_name);

        // Re-running identical records is a no-op and does not bump catalog version.
        $noOp = $importer->importRecords([
            [
                'productId' => 2,
                'productName' => 'AG Spironolactone',
                'registrationNumber' => 'A4-100160',
                'category' => 'Drugs',
                'activeIngredients' => 'Spironolactone',
                'strength' => '25 mg',
                'dosageForm' => 'Tablet',
                'manufacturerName' => 'Alpa Laboratories Limited',
                'status' => 'Active',
            ],
        ]);
        $this->assertSame(['imported' => 0, 'unchanged' => 1, 'skipped' => 0, 'version' => 1], $noOp);

        $second = $importer->importRecords([
            [
                'productId' => 2,
                'productName' => 'AG Spironolactone Updated',
                'registrationNumber' => 'A4-100160',
                'category' => 'Drugs',
                'status' => 'Ongoing Renewal',
            ],
        ]);

        $this->assertSame(['imported' => 1, 'unchanged' => 0, 'skipped' => 0, 'version' => 2], $second);
        $this->assertSame(1, NafdacProduct::count());
        $this->assertSame('Ongoing Renewal', $row->fresh()->status);
        $this->assertSame(2, $row->fresh()->catalog_version);
    }

    public function test_nafdac_catalog_endpoint_requires_auth_and_supports_nrn_search_and_delta_sync(): void
    {
        $this->getJson('/api/v1/app/catalog/nafdac')->assertStatus(401);

        $importer = app(NafdacCatalogImportService::class);
        $importer->importRecords([
            [
                'productId' => 10,
                'productName' => 'Emzor Paracetamol',
                'registrationNumber' => '04-1234',
                'category' => 'Drugs',
                'activeIngredients' => 'Paracetamol',
                'strength' => '500 mg',
                'dosageForm' => 'Tablet',
                'status' => 'Active',
            ],
            [
                'productId' => 20,
                'productName' => 'Augmentin',
                'registrationNumber' => 'A4-5678',
                'category' => 'Drugs',
                'activeIngredients' => 'Amoxicillin; Clavulanic Acid',
                'strength' => '625 mg',
                'dosageForm' => 'Tablet',
                'status' => 'Expired',
            ],
        ]);

        $byNrn = $this->actingAs($this->user)->getJson('/api/v1/app/catalog/nafdac?nrn=a45678')->assertOk();
        $this->assertSame(1, $byNrn->json('version'));
        $this->assertCount(1, $byNrn->json('items'));
        $this->assertSame('Augmentin', $byNrn->json('items.0.product_name'));

        $paged = $this->actingAs($this->user)->getJson('/api/v1/app/catalog/nafdac?per_page=1')->assertOk();
        $this->assertTrue($paged->json('has_more'));
        $this->assertSame(10, $paged->json('next_after_id'));

        $nextPage = $this->actingAs($this->user)->getJson('/api/v1/app/catalog/nafdac?per_page=1&after_id=10')->assertOk();
        $this->assertFalse($nextPage->json('has_more'));
        $this->assertSame(20, $nextPage->json('items.0.greenbook_product_id'));

        $upToDate = $this->actingAs($this->user)->getJson('/api/v1/app/catalog/nafdac?since=1')->assertOk();
        $this->assertCount(0, $upToDate->json('items'));
    }

    public function test_gtin_nafdac_barcode_bridge_records_store_links_and_resolves_consensus_match(): void
    {
        $importer = app(NafdacCatalogImportService::class);
        $importer->importRecords([
            [
                'productId' => 10,
                'productName' => 'Emzor Paracetamol',
                'registrationNumber' => '04-1234',
                'category' => 'Drugs',
                'activeIngredients' => 'Paracetamol',
                'strength' => '500 mg',
                'dosageForm' => 'Tablet',
                'status' => 'Active',
            ],
        ]);

        $this->actingAs($this->user)
            ->getJson('/api/v1/app/catalog/nafdac/barcode/6151234567890')
            ->assertOk()
            ->assertJsonPath('match', null);

        $this->actingAs($this->user)
            ->withHeader('X-Store-Id', 'store-a')
            ->postJson('/api/v1/app/catalog/nafdac/barcode-link', [
                'barcode' => '6151234567890',
                'nafdac_number' => '041234',
            ])
            ->assertOk()
            ->assertJsonPath('linked', true)
            ->assertJsonPath('greenbook_product_id', 10);

        $this->actingAs($this->user)
            ->getJson('/api/v1/app/catalog/nafdac/barcode/6151234567890')
            ->assertOk()
            ->assertJsonPath('match.product_name', 'Emzor Paracetamol')
            ->assertJsonPath('match.registration_number', '04-1234');
    }
}
