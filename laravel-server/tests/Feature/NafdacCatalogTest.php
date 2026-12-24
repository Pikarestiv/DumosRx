<?php

namespace Tests\Feature;

use App\Models\NafdacBarcodeLink;
use App\Models\NafdacProduct;
use App\Models\PermissionGroup;
use App\Models\Store;
use App\Models\User;
use App\Services\Catalog\NafdacCatalogImportService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class NafdacCatalogTest extends TestCase
{
    use RefreshDatabase;

    private User $ownerA;
    private Store $storeA;
    private User $ownerB;
    private Store $storeB;

    protected function setUp(): void
    {
        parent::setUp();

        $this->ownerA = User::create([
            'first_name' => 'Ada',
            'last_name' => 'Pharm',
            'email' => 'ada-nafdac@dumosrx.com',
            'email_verified_at' => now(),
            'password' => bcrypt('password'),
            'role' => 'store_owner',
            'is_active' => true,
        ]);
        $this->storeA = $this->makeStore($this->ownerA, 'Ada Pharmacy', 'ada-pharmacy');

        $this->ownerB = User::create([
            'first_name' => 'Bola',
            'last_name' => 'Chem',
            'email' => 'bola-nafdac@dumosrx.com',
            'email_verified_at' => now(),
            'password' => bcrypt('password'),
            'role' => 'store_owner',
            'is_active' => true,
        ]);
        $this->storeB = $this->makeStore($this->ownerB, 'Bola Pharmacy', 'bola-pharmacy');
    }

    private function makeStore(User $owner, string $name, string $slug, bool $isDemo = false): Store
    {
        $store = new Store([
            'user_id' => $owner->id,
            'name' => $name,
            'store_slug' => $slug,
            'store_type' => 'pharmacy',
            'currency' => 'NGN',
            'device_id' => 'DRX-TEST-'.$slug,
            'status' => 'Active',
            'is_demo' => $isDemo,
        ]);
        $store->id = (string) Str::uuid();
        $store->save();

        return $store;
    }

    public function test_import_still_succeeds_when_the_catalog_missing_counts_refresh_fails(): void
    {
        \Illuminate\Support\Facades\Schema::drop('catalog_products');

        $result = app(NafdacCatalogImportService::class)->importRecords([
            ['productId' => 2, 'productName' => 'AG Spironolactone', 'registrationNumber' => 'A4-100160', 'category' => 'Drugs', 'status' => 'Active'],
        ]);

        $this->assertSame(1, $result['imported']);
        $this->assertNotNull(NafdacProduct::find(2));
    }

    public function test_importer_normalizes_nrn_rejects_digitless_artifacts_and_marks_withdrawn_on_full_snapshot(): void
    {
        $this->assertSame('A4100160', NafdacProduct::normalizeNrn('NAFDAC REG. NO.: A4-100160'));
        $this->assertSame('041234', NafdacProduct::normalizeNrn('Reg No: 04 1234'));

        $importer = app(NafdacCatalogImportService::class);

        $first = $importer->importRecords([
            ['productId' => 2, 'productName' => 'AG Spironolactone', 'registrationNumber' => 'NAFDAC REG. NO. A4-100160', 'category' => 'Drugs', 'activeIngredients' => 'Spironolactone', 'strength' => '25 mg', 'dosageForm' => 'Tablet', 'manufacturerName' => 'Alpa Laboratories Limited', 'status' => 'Active'],
            ['productId' => 3, 'productName' => 'Bad Scrape Header', 'registrationNumber' => 'Status'],
            ['productId' => 4, 'productName' => 'Pending Number Drug', 'registrationNumber' => 'Not available yet'],
            ['productId' => 5, 'productName' => 'Later Delisted Drug', 'registrationNumber' => '04-9988', 'category' => 'Drugs', 'status' => 'Active'],
        ]);

        $this->assertSame(['imported' => 2, 'unchanged' => 0, 'skipped' => 2, 'version' => 1], $first);
        $row = NafdacProduct::findOrFail(2);
        $this->assertSame('A4100160', $row->normalized_nrn);
        $this->assertSame('ag spironolactone', $row->normalized_name);

        $noOp = $importer->importRecords([
            [
                'productId' => 2,
                'productName' => 'AG Spironolactone',
                'registrationNumber' => 'NAFDAC REG. NO. A4-100160',
                'category' => 'Drugs',
                'activeIngredients' => 'Spironolactone',
                'strength' => '25 mg',
                'dosageForm' => 'Tablet',
                'manufacturerName' => 'Alpa Laboratories Limited',
                'status' => 'Active',
            ],
        ]);
        $this->assertSame(['imported' => 0, 'unchanged' => 1, 'skipped' => 0, 'version' => 1], $noOp);
        $this->assertSame('Active', NafdacProduct::findOrFail(5)->status);

        $fullSnapshot = $importer->importRecords([
            [
                'productId' => 2,
                'productName' => 'AG Spironolactone',
                'registrationNumber' => 'NAFDAC REG. NO. A4-100160',
                'category' => 'Drugs',
                'activeIngredients' => 'Spironolactone',
                'strength' => '25 mg',
                'dosageForm' => 'Tablet',
                'manufacturerName' => 'Alpa Laboratories Limited',
                'status' => 'Active',
            ],
        ], true);

        $this->assertSame(['imported' => 1, 'unchanged' => 1, 'skipped' => 0, 'version' => 2], $fullSnapshot);
        $delisted = NafdacProduct::findOrFail(5);
        $this->assertSame('Withdrawn', $delisted->status);
        $this->assertSame(2, $delisted->catalog_version);
    }

    public function test_a_row_with_an_invalid_nrn_is_withdrawn_and_versioned_instead_of_deleted(): void
    {
        NafdacProduct::create([
            'greenbook_product_id' => 90, 'product_name' => 'Junk Row', 'normalized_name' => 'junk row',
            'registration_number' => 'Status', 'normalized_nrn' => 'STATUS', 'status' => 'Active', 'catalog_version' => 1,
        ]);
        $keep = ['productId' => 2, 'productName' => 'AG Spironolactone', 'registrationNumber' => 'A4-100160', 'status' => 'Active'];

        $result = app(NafdacCatalogImportService::class)->importRecords([$keep]);

        $junk = NafdacProduct::findOrFail(90);
        $this->assertSame('Withdrawn', $junk->status);
        $this->assertSame($result['version'], $junk->catalog_version);
    }

    public function test_full_import_refuses_a_file_far_smaller_than_the_catalog_unless_forced(): void
    {
        $path = tempnam(sys_get_temp_dir(), 'greenbook');
        file_put_contents($path, json_encode([['productId' => 1, 'productName' => 'Only One', 'registrationNumber' => 'A4-100160']]));
        foreach (range(10, 14) as $id) {
            NafdacProduct::create([
                'greenbook_product_id' => $id, 'product_name' => "P{$id}", 'normalized_name' => "p{$id}",
                'registration_number' => "A4-{$id}000", 'normalized_nrn' => "A4{$id}000", 'status' => 'Active', 'catalog_version' => 1,
            ]);
        }

        $this->artisan('catalog:import-nafdac', ['path' => $path, '--full' => true])->assertFailed();
        $this->assertSame('Active', NafdacProduct::findOrFail(10)->status);

        $this->artisan('catalog:import-nafdac', ['path' => $path, '--full' => true, '--force' => true])->assertSuccessful();
        $this->assertSame('Withdrawn', NafdacProduct::findOrFail(10)->status);
        unlink($path);
    }

    public function test_catalog_endpoint_supports_snapshot_pinned_pagination_version_reset_and_query_guards(): void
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

        $this->actingAs($this->ownerA)->getJson('/api/v1/app/catalog/nafdac?nrn[]=bad')->assertStatus(422);

        $punct = $this->actingAs($this->ownerA)->getJson('/api/v1/app/catalog/nafdac?nrn=---')->assertOk();
        $this->assertCount(0, $punct->json('items'));

        $byPrefixedQ = $this->actingAs($this->ownerA)->getJson('/api/v1/app/catalog/nafdac?q=NAFDAC+REG.+NO.+A4-5678')->assertOk();
        $this->assertCount(1, $byPrefixedQ->json('items'));
        $this->assertSame('Augmentin', $byPrefixedQ->json('items.0.product_name'));

        $page1 = $this->actingAs($this->ownerA)->getJson('/api/v1/app/catalog/nafdac?per_page=1')->assertOk();
        $this->assertSame(1, $page1->json('version'));
        $this->assertTrue($page1->json('has_more'));
        $this->assertSame(10, $page1->json('next_after_id'));

        $importer->importRecords([
            [
                'productId' => 5,
                'productName' => 'Mid Sync New Item',
                'registrationNumber' => 'B4-9900',
                'category' => 'Drugs',
                'status' => 'Active',
            ],
            [
                'productId' => 30,
                'productName' => 'Mid Sync Tail Item',
                'registrationNumber' => 'B4-9901',
                'category' => 'Drugs',
                'status' => 'Active',
            ],
        ]);

        $page2Pinned = $this->actingAs($this->ownerA)
            ->getJson('/api/v1/app/catalog/nafdac?per_page=5&after_id=10&snapshot_version=1')
            ->assertOk();
        $this->assertSame(1, $page2Pinned->json('version'));
        $this->assertSame([20], array_column($page2Pinned->json('items'), 'greenbook_product_id'));

        $deltaV2 = $this->actingAs($this->ownerA)->getJson('/api/v1/app/catalog/nafdac?since=1')->assertOk();
        $this->assertSame(2, $deltaV2->json('version'));
        $this->assertSame([5, 30], array_column($deltaV2->json('items'), 'greenbook_product_id'));

        $rollback = $this->actingAs($this->ownerA)->getJson('/api/v1/app/catalog/nafdac?since=99')->assertOk();
        $this->assertTrue($rollback->json('reset'));
        $this->assertSame(2, $rollback->json('version'));
        $this->assertCount(4, $rollback->json('items'));
    }

    public function test_barcode_bridge_enforces_tenancy_rbac_impersonation_demo_isolation_and_nrn_disambiguation(): void
    {
        $importer = app(NafdacCatalogImportService::class);
        $importer->importRecords([
            [
                'productId' => 94,
                'productName' => 'Getryl 2 mg',
                'registrationNumber' => 'A4-6223',
                'category' => 'Drugs',
                'activeIngredients' => 'Glimepiride',
                'strength' => '2 mg',
                'status' => 'Active',
            ],
            [
                'productId' => 7976,
                'productName' => 'Amonex Capsules',
                'registrationNumber' => 'A4-6223',
                'category' => 'Drugs',
                'activeIngredients' => 'Amoxicillin',
                'strength' => '250 mg',
                'status' => 'Active',
            ],
            [
                'productId' => 10,
                'productName' => 'Emzor Paracetamol',
                'registrationNumber' => '04-1234',
                'category' => 'Drugs',
                'strength' => '500 mg',
                'status' => 'Active',
            ],
        ]);

        $this->actingAs($this->ownerA)
            ->withHeader('X-Store-Id', $this->storeB->id)
            ->postJson('/api/v1/app/catalog/nafdac/barcode-link', [
                'barcode' => '6151234567890',
                'nafdac_number' => '04-1234',
            ])
            ->assertStatus(403);

        $cashierGroup = PermissionGroup::create([
            'id' => (string) Str::uuid(),
            'store_id' => $this->storeA->id,
            'name' => 'Cashier Only',
            'based_on_role' => 'cashier',
            'permissions' => ['make_sales'],
        ]);
        $cashier = User::create([
            'first_name' => 'Cash',
            'last_name' => 'Staff',
            'email' => 'cashier-nafdac@dumosrx.com',
            'email_verified_at' => now(),
            'password' => bcrypt('password'),
            'role' => 'cashier',
            'store_id' => $this->storeA->id,
            'permission_group_id' => $cashierGroup->id,
            'is_active' => true,
        ]);
        $this->actingAs($cashier)
            ->withHeader('X-Store-Id', $this->storeA->id)
            ->postJson('/api/v1/app/catalog/nafdac/barcode-link', [
                'barcode' => '6151234567890',
                'nafdac_number' => '04-1234',
            ])
            ->assertStatus(403);

        $impersonationPlain = $this->ownerA->createToken('Impersonation Token')->plainTextToken;
        $this->withHeader('Authorization', 'Bearer '.$impersonationPlain)
            ->withHeader('X-Store-Id', $this->storeA->id)
            ->postJson('/api/v1/app/catalog/nafdac/barcode-link', [
                'barcode' => '6151234567890',
                'nafdac_number' => '04-1234',
            ])
            ->assertStatus(403);

        $demoStore = $this->makeStore($this->ownerA, 'Demo Pharm', 'demo-pharm', true);
        Sanctum::actingAs($this->ownerA);
        $this->withHeader('X-Store-Id', $demoStore->id)
            ->postJson('/api/v1/app/catalog/nafdac/barcode-link', [
                'barcode' => '6151234567890',
                'nafdac_number' => '04-1234',
            ])
            ->assertOk()
            ->assertJsonPath('linked', false)
            ->assertJsonPath('reason', 'demo_store');
        $this->assertSame(0, NafdacBarcodeLink::count());

        $this->withHeader('X-Store-Id', $this->storeA->id)
            ->postJson('/api/v1/app/catalog/nafdac/barcode-link', [
                'barcode' => '6159990001112',
                'nafdac_number' => 'A4-6223',
            ])
            ->assertOk()
            ->assertJsonPath('linked', false)
            ->assertJsonPath('reason', 'ambiguous_nrn');

        $this->withHeader('X-Store-Id', $this->storeA->id)
            ->postJson('/api/v1/app/catalog/nafdac/barcode-link', [
                'barcode' => 'RX/6159990001',
                'nafdac_number' => 'A46223',
                'greenbook_product_id' => 7976,
            ])
            ->assertOk()
            ->assertJsonPath('linked', true)
            ->assertJsonPath('greenbook_product_id', 7976);

        Sanctum::actingAs($this->ownerB);
        $this->withHeader('X-Store-Id', $this->storeB->id)
            ->postJson('/api/v1/app/catalog/nafdac/barcode-link', [
                'barcode' => 'RX/6159990001',
                'nafdac_number' => 'A4-6223',
                'product_name' => 'Getryl 2 mg',
            ])
            ->assertOk()
            ->assertJsonPath('greenbook_product_id', 94);

        $this->withHeader('X-Store-Id', $this->storeB->id)
            ->getJson('/api/v1/app/catalog/nafdac/barcode-lookup?barcode='.urlencode('RX/6159990001'))
            ->assertOk()
            ->assertJsonPath('match.greenbook_product_id', 94);

        Sanctum::actingAs($this->ownerA);
        $this->withHeader('X-Store-Id', $this->storeA->id)
            ->getJson('/api/v1/app/catalog/nafdac/barcode-lookup?barcode='.urlencode('RX/6159990001'))
            ->assertOk()
            ->assertJsonPath('match.greenbook_product_id', 7976);
    }
}
