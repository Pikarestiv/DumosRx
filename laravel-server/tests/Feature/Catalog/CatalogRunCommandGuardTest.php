<?php

namespace Tests\Feature\Catalog;

use App\Models\Catalog\CatalogMatch;
use App\Models\Catalog\CatalogObservation;
use App\Models\Catalog\CatalogRun;
use App\Models\Product;
use App\Models\Store;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Concerns\BuildsCatalogEntries;
use Tests\TestCase;

class CatalogRunCommandGuardTest extends TestCase
{
    use BuildsCatalogEntries;
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        config(['catalog.refresh_enabled' => true]);
    }

    private function running(string $action, int $minutesAgo): void
    {
        CatalogRun::create([
            'action' => $action, 'status' => 'running', 'active_action' => $action, 'requested_by' => (string) Str::uuid(),
            'started_at' => now()->subMinutes($minutesAgo), 'heartbeat_at' => now()->subMinutes($minutesAgo),
        ]);
    }

    private function storeProduct(): void
    {
        $owner = User::create(['first_name' => 'O', 'last_name' => 'A', 'email' => 'o@dumosrx.com', 'password' => bcrypt('x'), 'role' => 'store_owner']);
        $store = Store::create(['user_id' => $owner->id, 'name' => 'a', 'store_slug' => 'a', 'device_id' => 'WEB-a']);
        Product::create(['user_id' => $owner->id, 'store_id' => $store->id, 'name' => 'Panadol 500mg', 'strength' => '500mg', 'selling_price' => 100, 'default_cost_price' => 50]);
    }

    public static function refreshFamily(): array
    {
        return ['refresh' => ['refresh', 'catalog:refresh'], 'reconcile' => ['reconcile', 'catalog:refresh']];
    }

    #[DataProvider('refreshFamily')]
    public function test_catalog_refresh_skips_while_a_panel_refresh_or_reconcile_is_active(string $action, string $command): void
    {
        $this->storeProduct();
        $this->running($action, 2);

        $this->artisan($command)->expectsOutputToContain('already running from the Catalog data panel')->assertSuccessful();

        $this->assertSame(0, CatalogObservation::count());
    }

    public function test_catalog_rebuild_skips_while_a_panel_rebuild_is_active(): void
    {
        $this->matcher()->matchObservation($this->observe('a'));
        $this->running('rebuild', 2);

        $this->artisan('catalog:rebuild')->expectsOutputToContain('already running from the Catalog data panel')->assertSuccessful();

        $this->assertSame(1, CatalogMatch::count());
        $this->assertNotNull(CatalogMatch::sole()->variant_id);
    }

    public function test_a_stale_or_other_family_run_does_not_block_the_commands(): void
    {
        $this->storeProduct();
        $this->running('refresh', 16);
        $this->running('rebuild', 1);

        $this->artisan('catalog:refresh')->assertSuccessful();

        $this->assertSame(1, CatalogObservation::count());
    }
}
