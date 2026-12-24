<?php

namespace Tests\Feature\Catalog;

use App\Models\Catalog\CatalogImport;
use App\Models\Catalog\CatalogRun;
use App\Models\Catalog\CatalogVariant;
use App\Models\NafdacProduct;
use App\Models\Product;
use App\Models\Store;
use App\Models\User;
use App\Services\Catalog\CatalogMissingCounts;
use App\Services\Catalog\CatalogRunService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

class CatalogRunSafetyTest extends TestCase
{
    use RefreshDatabase;

    private string $actor;

    protected function setUp(): void
    {
        parent::setUp();
        $this->freezeSecond();
        config(['catalog.refresh_enabled' => true, 'catalog.run_budget_seconds' => 0, 'cache.default' => 'array']);
        $this->actor = (string) Str::uuid();
    }

    private function runs(): CatalogRunService
    {
        return app(CatalogRunService::class);
    }

    private function nafdac(int $id): void
    {
        NafdacProduct::create([
            'greenbook_product_id' => $id, 'product_name' => "Drug {$id}", 'normalized_name' => "drug {$id}",
            'registration_number' => "A4-{$id}", 'normalized_nrn' => "A4{$id}", 'strength' => '250mg',
            'dosage_form' => 'Capsule', 'pack_size' => '10x10', 'active_ingredients' => 'Amoxicillin',
            'manufacturer_name' => 'Beecham', 'catalog_version' => 1,
        ]);
    }

    private function running(string $action, int $minutesAgo = 1, ?array $cursor = null): CatalogRun
    {
        return CatalogRun::create([
            'action' => $action, 'status' => 'running', 'active_action' => $action, 'cursor' => $cursor,
            'requested_by' => $this->actor, 'started_at' => now()->subMinutes($minutesAgo), 'heartbeat_at' => now()->subMinutes($minutesAgo),
        ]);
    }

    private function storeWithProduct(string $slug): Store
    {
        $owner = User::firstOrCreate(['email' => 'o@dumosrx.com'], ['first_name' => 'O', 'last_name' => 'A', 'password' => bcrypt('x'), 'role' => 'store_owner']);
        $store = Store::create(['user_id' => $owner->id, 'name' => $slug, 'store_slug' => $slug, 'device_id' => 'WEB-'.$slug]);
        Product::create(['user_id' => $owner->id, 'store_id' => $store->id, 'name' => 'Panadol 500mg', 'strength' => '500mg', 'pack_size' => '12', 'selling_price' => 100, 'default_cost_price' => 50]);

        return $store;
    }

    public function test_a_step_while_another_step_holds_the_run_lock_runs_no_batch(): void
    {
        $this->nafdac(10);
        $run = $this->running('import_nafdac');
        $lock = Cache::lock('catalog-run:'.$run->id, 60);
        $this->assertTrue($lock->get());

        $stepped = $this->runs()->step($run);

        $this->assertSame(['running', 0, null], [$stepped->status, $stepped->processed, $stepped->cursor]);
        $this->assertSame(0, CatalogImport::count());
        $this->assertSame(0, CatalogVariant::count());
        $lock->release();
        $this->assertSame('succeeded', $this->runs()->step($run)->status);
    }

    public function test_stepping_a_stale_copy_of_a_finished_run_does_not_regress_it(): void
    {
        $this->nafdac(10);
        $run = $this->running('import_nafdac');
        $staleCopy = $run->replicate()->forceFill(['id' => $run->id]);
        $staleCopy->exists = true;
        $finished = $this->runs()->step($run)->fresh()->toArray();
        $this->travel(1)->minutes();

        $again = $this->runs()->step($staleCopy);

        $this->assertSame('succeeded', $again->status);
        $this->assertSame($finished, $run->fresh()->toArray());
        $this->assertSame(1, CatalogImport::count());
    }

    public function test_a_refresh_with_a_failing_store_ends_failed_with_stores_failed_and_keeps_its_summary(): void
    {
        $a = $this->storeWithProduct('a');
        $this->storeWithProduct('b');
        DB::listen(function ($query) use ($a) {
            if (str_contains($query->sql, 'insert into "catalog_observations"') && in_array($a->id, $query->bindings, true)) {
                throw new \RuntimeException('simulated failure');
            }
        });
        config(['catalog.run_budget_seconds' => 1000]);

        $run = $this->runs()->start('reconcile', $this->actor);

        $this->assertSame(['failed', 'stores_failed'], [$run->status, $run->error_code]);
        $this->assertSame(1, $run->summary['failed_stores']);
        $this->assertSame(['stores' => 2, 'upserted' => 1, 'tombstoned' => 0, 'failed_stores' => 1], $this->runs()->data()['last_runs']['reconcile']['summary']);
    }

    public function test_a_finished_refresh_run_refreshes_the_missing_counts(): void
    {
        $this->storeWithProduct('a');
        Cache::forever(CatalogMissingCounts::CACHE_KEY, ['category' => 99, 'barcode' => 99, 'nafdac' => 99, 'details' => 99]);
        config(['catalog.run_budget_seconds' => 1000]);

        $this->assertSame('succeeded', $this->runs()->start('refresh', $this->actor)->status);

        $this->assertSame(1, Cache::get(CatalogMissingCounts::CACHE_KEY)['barcode']);
    }

    public function test_an_import_undone_or_removed_mid_run_fails_the_run_without_importing(): void
    {
        $this->nafdac(10);
        $this->nafdac(20);
        $reverted = CatalogImport::create(['source' => 'nafdac', 'status' => 'reverted', 'reverted_at' => now()]);
        $undone = $this->running('import_nafdac', 1, ['import_id' => $reverted->id, 'after' => 10]);

        $stepped = $this->runs()->step($undone);
        $this->assertSame(['failed', 'import_failed'], [$stepped->status, $stepped->error_code]);

        $missing = $this->running('import_suggestions', 1, ['import_id' => (string) Str::uuid(), 'offset' => 1]);
        $stepped = $this->runs()->step($missing);
        $this->assertSame(['failed', 'import_failed'], [$stepped->status, $stepped->error_code]);
        $this->assertSame(0, CatalogVariant::count());
        $this->assertSame(1, CatalogImport::count());
    }

    public function test_abandoning_an_import_run_marks_its_running_import_failed(): void
    {
        $import = CatalogImport::create(['source' => 'nafdac', 'status' => 'running']);
        $stale = $this->running('import_nafdac', 16, ['import_id' => $import->id, 'after' => 10]);

        $this->runs()->start('import_nafdac', $this->actor);

        $this->assertSame('abandoned', $stale->fresh()->status);
        $this->assertSame('failed', $import->fresh()->status);
    }
}
