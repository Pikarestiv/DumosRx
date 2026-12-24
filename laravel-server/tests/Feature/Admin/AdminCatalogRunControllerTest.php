<?php

namespace Tests\Feature\Admin;

use App\Models\Catalog\CatalogRun;
use App\Models\Catalog\CatalogVariant;
use App\Models\NafdacProduct;
use App\Models\Product;
use App\Models\Store;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\Concerns\AssertsStoreTablesUntouched;
use Tests\TestCase;

class AdminCatalogRunControllerTest extends TestCase
{
    use AssertsStoreTablesUntouched;
    use RefreshDatabase;

    private const BASE = '/api/v1/admin/catalog';

    private const RUN_KEYS = ['id', 'action', 'status', 'processed', 'total', 'error_code', 'started_at', 'finished_at', 'summary'];

    private User $admin;

    protected function setUp(): void
    {
        parent::setUp();
        config(['catalog.refresh_enabled' => true]);
        $this->admin = User::create(['first_name' => 'S', 'last_name' => 'A', 'email' => 'sa@dumosrx.com', 'password' => bcrypt('x'), 'role' => 'super_admin']);
        Sanctum::actingAs($this->admin);
    }

    private function storeWithProduct(): Store
    {
        $owner = User::create(['first_name' => 'O', 'last_name' => 'A', 'email' => 'o@dumosrx.com', 'password' => bcrypt('x'), 'role' => 'store_owner']);
        $store = Store::create(['user_id' => $owner->id, 'name' => 'Zebra Crossing Pharmacy', 'store_slug' => 'zebra', 'device_id' => 'WEB-zebra']);
        Product::create(['user_id' => $owner->id, 'store_id' => $store->id, 'name' => 'Panadol 500mg Tablets', 'strength' => '500mg', 'pack_size' => '12', 'selling_price' => 98765, 'default_cost_price' => 87654]);

        return $store;
    }

    public function test_starting_a_refresh_returns_the_run_and_only_reads_store_tables(): void
    {
        $this->storeWithProduct();

        $this->assertStoreTablesUntouched(function () use (&$response) {
            $response = $this->postJson(self::BASE.'/runs', ['action' => 'refresh'])->assertOk();
        });

        $this->assertSame(self::RUN_KEYS, array_keys($response->json()));
        $this->assertSame(['refresh', 'succeeded', 1, 1], [$response->json('action'), $response->json('status'), $response->json('processed'), $response->json('total')]);
        $this->assertSame(['stores' => 1, 'upserted' => 1, 'tombstoned' => 0, 'failed_stores' => 0], $response->json('summary'));
        $this->assertSame($this->admin->id, CatalogRun::sole()->requested_by);
    }

    public function test_the_data_panel_has_a_fixed_shape_without_store_names_or_prices(): void
    {
        $this->storeWithProduct();
        $this->postJson(self::BASE.'/runs', ['action' => 'refresh'])->assertOk();

        $response = $this->getJson(self::BASE.'/data')->assertOk();

        $this->assertSame(['counts', 'last_runs', 'active_run', 'refresh_enabled', 'imports_enabled'], array_keys($response->json()));
        $this->assertSame(['families', 'variants', 'observations', 'possible', 'conflict', 'unmatched'], array_keys($response->json('counts')));
        $this->assertSame(1, $response->json('counts.observations'));
        $this->assertSame(['import_suggestions', 'import_nafdac', 'refresh', 'reconcile', 'rebuild'], array_keys($response->json('last_runs')));
        $this->assertSame(['status', 'processed', 'total', 'error_code', 'started_at', 'finished_at', 'summary'], array_keys($response->json('last_runs.refresh')));
        $this->assertSame(['stores' => 1, 'upserted' => 1, 'tombstoned' => 0, 'failed_stores' => 0], $response->json('last_runs.refresh.summary'));
        $this->assertNull($response->json('active_run'));
        foreach (['Zebra', '98765', '87654'] as $secret) {
            $this->assertStringNotContainsString($secret, $response->getContent());
        }
    }

    public function test_a_gate_refusal_is_a_422_with_a_fixed_code(): void
    {
        config(['catalog.refresh_enabled' => false]);

        foreach (['refresh', 'reconcile', 'rebuild'] as $action) {
            $this->postJson(self::BASE.'/runs', ['action' => $action])->assertStatus(422)
                ->assertExactJson(['message' => 'Catalog refresh, reconcile and rebuild are turned off on this server.', 'error_code' => 'refresh_disabled']);
        }
        $this->app['env'] = 'production';
        $this->postJson(self::BASE.'/runs', ['action' => 'import_nafdac'])->assertStatus(422)->assertJsonPath('error_code', 'imports_disabled');
        $this->assertFalse($this->getJson(self::BASE.'/data')->json('imports_enabled'));
        $this->assertSame(0, CatalogRun::count());
    }

    public function test_the_action_must_be_one_of_the_five(): void
    {
        foreach ([[], ['action' => 'drop'], ['action' => ['refresh']]] as $body) {
            $this->postJson(self::BASE.'/runs', $body)->assertStatus(422)->assertJsonValidationErrors('action');
        }
        $this->assertSame(0, CatalogRun::count());
    }

    public function test_stepping_an_unknown_or_malformed_id_is_not_found(): void
    {
        $this->postJson(self::BASE.'/runs/'.Str::uuid().'/step')->assertNotFound()->assertExactJson(['message' => 'Catalog entry not found.']);
        $this->postJson(self::BASE.'/runs/not-a-uuid/step')->assertNotFound();
    }

    public function test_a_failing_step_reports_a_fixed_code_and_never_the_exception_text(): void
    {
        NafdacProduct::create([
            'greenbook_product_id' => 7, 'product_name' => 'Amoxil', 'normalized_name' => 'amoxil', 'registration_number' => 'A4-7',
            'normalized_nrn' => 'A47', 'strength' => '250mg', 'dosage_form' => 'Capsule', 'pack_size' => '10', 'active_ingredients' => 'Amoxicillin',
            'manufacturer_name' => 'Beecham', 'catalog_version' => 1,
        ]);
        CatalogVariant::creating(fn () => throw new \RuntimeException('SQLSTATE secret /home/dumos'));
        $run = CatalogRun::create(['action' => 'import_nafdac', 'status' => 'running', 'active_action' => 'import_nafdac', 'requested_by' => $this->admin->id, 'started_at' => now(), 'heartbeat_at' => now()]);

        $response = $this->postJson(self::BASE."/runs/{$run->id}/step")->assertOk();

        $this->assertSame(['failed', 'import_failed'], [$response->json('status'), $response->json('error_code')]);
        $this->assertStringNotContainsString('secret', $response->getContent());
        $this->assertStringNotContainsString('secret', $this->getJson(self::BASE.'/data')->getContent());
        $this->assertSame('failed', $this->postJson(self::BASE."/runs/{$run->id}/step")->assertOk()->json('status'));
    }

    public function test_a_second_start_returns_the_active_run(): void
    {
        $active = CatalogRun::create(['action' => 'rebuild', 'status' => 'running', 'active_action' => 'rebuild', 'requested_by' => $this->admin->id, 'started_at' => now(), 'heartbeat_at' => now()]);

        $this->postJson(self::BASE.'/runs', ['action' => 'rebuild'])->assertOk()->assertJsonPath('id', $active->id);
        $this->assertSame(1, CatalogRun::count());
    }

    public function test_an_unexpected_error_is_a_500_without_internals(): void
    {
        Schema::drop('catalog_runs');

        $response = $this->getJson(self::BASE.'/data')->assertStatus(500);

        $this->assertSame(['error' => 'Catalog request failed.'], $response->json());
    }
}
