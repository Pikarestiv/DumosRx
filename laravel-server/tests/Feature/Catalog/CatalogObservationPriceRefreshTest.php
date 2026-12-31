<?php

namespace Tests\Feature\Catalog;

use App\Models\Catalog\CatalogObservation;
use App\Models\Product;
use App\Services\Catalog\CatalogMatchService;
use App\Services\Catalog\CatalogObservationRefresher;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\Concerns\RefreshesCatalogObservations;
use Tests\TestCase;

class CatalogObservationPriceRefreshTest extends TestCase
{
    use RefreshDatabase;
    use RefreshesCatalogObservations;

    public function test_selling_price_is_copied(): void
    {
        $store = $this->store('a');
        $product = $this->product($store, ['selling_price' => 150.5]);

        $this->refresh();

        $this->assertSame('150.50', $this->observation($store, $product)->selling_price);
    }

    public function test_observation_without_a_price_is_backfilled_by_reconcile(): void
    {
        $store = $this->store('a');
        $product = $this->product($store);
        $this->refresh();
        CatalogObservation::query()->update(['selling_price' => null]);

        $this->assertSame(1, $this->refresh(true)->upserted);
        $this->assertSame('150.00', $this->observation($store, $product)->selling_price);
    }

    public function test_price_change_with_stale_updated_at_is_caught_by_reconcile_only(): void
    {
        $store = $this->store('a');
        $product = $this->product($store);
        $this->refresh();
        $fingerprint = $this->observation($store, $product)->fingerprint;

        DB::table('products')->where('id', $product->id)->update(['selling_price' => 175, 'updated_at' => '2000-01-01 00:00:00']);

        $this->assertSame(0, $this->refresh()->upserted);
        $this->assertSame('150.00', $this->observation($store, $product)->selling_price);

        $this->assertSame(1, $this->refresh(true)->upserted);
        $this->assertSame('175.00', $this->observation($store, $product)->selling_price);
        $this->assertSame($fingerprint, $this->observation($store, $product)->fingerprint);
    }

    public function test_price_change_picked_up_by_the_watermark_updates_the_observation(): void
    {
        $store = $this->store('a');
        $product = $this->product($store);
        $this->refresh();

        Product::where('id', $product->id)->update(['selling_price' => 200, 'updated_at' => now()->addMinute()]);

        $this->assertSame(1, $this->refresh()->upserted);
        $this->assertSame('200.00', $this->observation($store, $product)->selling_price);
    }

    public function test_price_only_change_does_not_rematch(): void
    {
        $store = $this->store('a');
        $product = $this->product($store);
        $this->refresh();
        $this->mock(CatalogMatchService::class)->shouldNotReceive('matchObservation');
        DB::table('products')->where('id', $product->id)->update(['selling_price' => 999]);

        $stats = app(CatalogObservationRefresher::class)->refresh(true);

        $this->assertSame([1, []], [$stats->upserted, $stats->changedObservationIds]);
        $this->assertSame('999.00', $this->observation($store, $product)->selling_price);
    }
}
