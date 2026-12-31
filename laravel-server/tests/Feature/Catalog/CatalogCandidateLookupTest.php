<?php

namespace Tests\Feature\Catalog;

use App\Models\Catalog\CatalogMatch;
use App\Models\Catalog\CatalogObservation;
use App\Models\Catalog\CatalogProduct;
use App\Services\Catalog\CatalogDecisionApplier;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\Concerns\BuildsCatalogEntries;
use Tests\TestCase;

class CatalogCandidateLookupTest extends TestCase
{
    use BuildsCatalogEntries;
    use RefreshDatabase;

    private const BARCODE = '6150123456780';

    public function test_blank_strength_observation_is_a_possible_match_not_a_second_family(): void
    {
        $family = $this->family();
        $this->variant($family);
        $observation = $this->observe('a', ['name' => 'Panadol', 'strength' => null, 'dosage_form' => null]);

        $match = $this->matcher()->matchObservation($observation);

        $this->assertSame(['possible', null], [$match->confidence, $match->variant_id]);
        $this->assertSame([$family->id], $match->differences['candidate_family_ids']);
        $this->assertSame(1, CatalogProduct::count());
    }

    public function test_generic_name_finds_a_family_listed_under_the_generic(): void
    {
        $family = $this->family(['brand' => null, 'generic_name' => 'Paracetamol']);
        $observation = $this->observe('a', ['name' => 'Emzor Paracetamol 500mg Tablets']);

        $match = $this->matcher()->matchObservation($observation);

        $this->assertContains($family->id, $match->differences['candidate_family_ids'] ?? []);
    }

    public function test_gtin12_barcode_finds_its_gtin13_form(): void
    {
        $family = $this->family(['brand' => 'Kofof']);
        $variant = $this->variant($family, ['barcode' => '0615012345676']);
        $observation = $this->observe('a', ['name' => 'Panadol 500mg Tablets', 'barcode' => '615012345676']);

        $match = $this->matcher()->matchObservation($observation);

        $this->assertSame('possible', $match->confidence);
        $this->assertSame([$family->id], $match->differences['candidate_family_ids']);
        $this->assertContains($variant->id, $match->differences['candidate_variant_ids']);
        $this->assertSame(1, CatalogProduct::count());
    }

    public function test_decision_lookup_does_not_scale_with_decision_count(): void
    {
        $now = now()->toDateTimeString();
        foreach (array_chunk(range(1, 3000), 500) as $chunk) {
            DB::table('catalog_decisions')->insert(array_map(fn ($i) => [
                'id' => (string) Str::uuid(), 'type' => $i % 2 ? 'ignore' : 'same', 'created_at' => $now, 'updated_at' => $now,
                'target' => json_encode(['observation' => ['store_id' => "s{$i}", 'store_product_id' => "p{$i}"], 'variant_id' => null]),
            ], $chunk));
        }
        $applier = app(CatalogDecisionApplier::class);
        $applier->preload();
        $observations = array_map(fn ($i) => new CatalogObservation(['store_id' => "s{$i}", 'store_product_id' => "p{$i}"]), range(1, 3000));

        $started = microtime(true);
        $ignored = array_sum(array_map(fn ($o) => (int) $applier->outcome($o)['ignored'], $observations));
        $elapsed = microtime(true) - $started;

        $this->assertSame(1500, $ignored);
        $this->assertLessThan(10.0, $elapsed);
    }

    public function test_candidate_lookup_is_bounded(): void
    {
        $this->variant($this->family(), ['barcode' => self::BARCODE]);
        $small = $this->queriesToMatch($this->observe('a', ['barcode' => self::BARCODE]));

        foreach (range(1, 80) as $i) {
            $this->variant($this->family(['brand' => "Panadol Brand{$i}", 'strength' => "{$i}0mg"]), ['barcode' => null, 'nafdac_number' => "A4-{$i}000"]);
            $this->variant($this->family(['brand' => "Other{$i}", 'generic_name' => "Other{$i}"]));
        }
        $large = $this->queriesToMatch($this->observe('b', ['barcode' => self::BARCODE]));

        $this->assertSame(count($small), count($large));
        $unbounded = array_filter($large, fn ($q) => str_starts_with($q, 'select') && preg_match('/from "catalog_(products|variants)"/', $q) && ! str_contains($q, 'where'));
        $this->assertSame([], array_values($unbounded));
        $this->assertSame(2, CatalogMatch::where('confidence', 'high')->count());
    }

    private function queriesToMatch(CatalogObservation $observation): array
    {
        DB::flushQueryLog();
        DB::enableQueryLog();
        $this->matcher()->matchObservation($observation);
        $sql = array_column(DB::getQueryLog(), 'query');
        DB::disableQueryLog();

        return $sql;
    }
}
