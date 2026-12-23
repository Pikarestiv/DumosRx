<?php

namespace Tests\Feature\Catalog;

use App\Models\Catalog\CatalogDecision;
use App\Models\Catalog\CatalogFieldValue;
use App\Models\Catalog\CatalogMatch;
use App\Models\Catalog\CatalogObservation;
use App\Models\Catalog\CatalogProduct;
use App\Models\Catalog\CatalogVariant;
use App\Models\Product;
use App\Models\Store;
use App\Models\User;
use App\Services\Catalog\CatalogIdentityKey;
use App\Services\Catalog\CatalogObservationRefresher;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\Concerns\AssertsStoreTablesUntouched;
use Tests\Concerns\BuildsCatalogEntries;
use Tests\TestCase;

class CatalogMatchingTest extends TestCase
{
    use AssertsStoreTablesUntouched;
    use BuildsCatalogEntries;
    use RefreshDatabase;

    private const BARCODE = '6150123456780';

    public function test_unmatched_observation_creates_family_and_variant(): void
    {
        $observation = $this->observe('a', ['barcode' => self::BARCODE]);

        $match = $this->matcher()->matchObservation($observation);

        $family = CatalogProduct::sole();
        $variant = CatalogVariant::sole();
        $this->assertSame(['auto', 'active', 'Panadol 500mg Tablets', '500mg'], [$family->origin, $family->status, $family->brand, $family->strength]);
        $familyKey = CatalogIdentityKey::family(['brand' => 'Panadol 500mg Tablets', 'generic_name' => 'Paracetamol', 'strength' => '500mg', 'dosage_form' => 'Tablet']);
        $this->assertSame($familyKey, $family->identity_key);
        $this->assertSame(CatalogIdentityKey::variant($familyKey, ['pack_size' => '12', 'barcode' => self::BARCODE]), $variant->identity_key);
        $this->assertSame([$family->id, '12', self::BARCODE, 'auto'], [$variant->catalog_product_id, $variant->pack_size, $variant->barcode, $variant->origin]);
        $this->assertSame([$variant->id, 'high'], [$match->variant_id, $match->confidence]);
        $this->assertSame($variant->id, $this->variantOf($observation));
        $manufacturer = CatalogFieldValue::where(['owner_type' => 'product', 'owner_id' => $family->id, 'field' => 'manufacturer'])->sole();
        $this->assertSame(['GSK', 'Store', 'Store scan'], [$manufacturer->value, $manufacturer->source, $manufacturer->source_ref]);
        $this->assertSame(self::BARCODE, CatalogFieldValue::where(['owner_type' => 'variant', 'owner_id' => $variant->id, 'field' => 'barcode', 'source' => 'Store'])->value('value'));
    }

    public function test_second_store_observation_joins_it(): void
    {
        $first = $this->observe('a');
        $this->matcher()->matchObservation($first);
        $second = $this->observe('b', ['name' => 'PANADOL 500MG TAB', 'manufacturer' => 'Emzor']);

        $match = $this->matcher()->matchObservation($second);

        $this->assertSame([1, 1], [CatalogProduct::count(), CatalogVariant::count()]);
        $this->assertSame('high', $match->confidence);
        $this->assertSame($this->variantOf($first), $this->variantOf($second));
    }

    public function test_pack_24_becomes_new_variant_of_same_family(): void
    {
        $twelve = $this->observe('a');
        $this->matcher()->matchObservation($twelve);
        $twentyFour = $this->observe('b', ['pack_size' => '24']);

        $this->matcher()->matchObservation($twentyFour);

        $this->assertSame([1, 2], [CatalogProduct::count(), CatalogVariant::count()]);
        $variant = CatalogVariant::find($this->variantOf($twentyFour));
        $this->assertSame(['24', CatalogProduct::sole()->id], [$variant->pack_size, $variant->catalog_product_id]);
        $this->assertNotSame($this->variantOf($twelve), $variant->id);
    }

    public function test_possible_match_is_not_grouped_but_listed(): void
    {
        $family = $this->family();
        $variant = $this->variant($family);
        $observation = $this->observe('a', ['name' => 'Panadol Extra 500mg Tablets']);

        $match = $this->matcher()->matchObservation($observation);

        $this->assertSame(['possible', null], [$match->confidence, $match->variant_id]);
        $this->assertSame([$family->id], $match->differences['candidate_family_ids']);
        $this->assertContains($variant->id, $match->differences['candidate_variant_ids']);
        $this->assertSame([1, 1], [CatalogProduct::count(), CatalogVariant::count()]);
        $this->assertSame('possible', CatalogMatch::find($observation->id)->confidence);
    }

    public function test_conflict_match_is_stored_not_grouped(): void
    {
        $family = $this->family();
        $this->variant($family, ['barcode' => self::BARCODE]);
        $observation = $this->observe('a', ['strength' => '1000mg', 'name' => 'Panadol 1000mg Tablets', 'barcode' => self::BARCODE]);

        $match = $this->matcher()->matchObservation($observation);

        $this->assertSame(['conflict', null], [$match->confidence, $match->variant_id]);
        $this->assertSame([$family->id], $match->differences['candidate_family_ids']);
        $this->assertSame([1, 1], [CatalogProduct::count(), CatalogVariant::count()]);
    }

    public function test_same_decision_survives_rebuild(): void
    {
        $anchor = $this->observe('a');
        $this->matcher()->matchObservation($anchor);
        $extra = $this->observe('b', ['name' => 'Panadol Extra 500mg Tablets']);
        $this->assertSame('possible', $this->matcher()->matchObservation($extra)->confidence);
        $this->decide('same', ['observation' => $this->key($extra), 'variant_id' => $this->variantOf($anchor)]);

        $this->matcher()->matchObservation($extra);
        $this->assertSame($this->variantOf($anchor), $this->variantOf($extra));

        $this->matcher()->rebuild();

        $this->assertSame($this->variantOf($anchor), $this->variantOf($extra));
        $this->assertSame(1, CatalogDecision::count());
    }

    public function test_different_decision_blocks_high_match(): void
    {
        $anchor = $this->observe('a');
        $this->matcher()->matchObservation($anchor);
        $variantId = $this->variantOf($anchor);
        $againstVariant = $this->observe('b');
        $againstObservation = $this->observe('c');
        $this->decide('different', ['a' => ['observation' => $this->key($againstVariant)], 'b' => ['variant_id' => $variantId]]);
        $this->decide('different', ['a' => ['observation' => $this->key($anchor)], 'b' => ['observation' => $this->key($againstObservation)]]);

        $this->assertNull($this->matcher()->matchObservation($againstVariant)->variant_id);
        $this->assertNull($this->matcher()->matchObservation($againstObservation)->variant_id);
        $this->matcher()->rebuild();

        $this->assertSame($variantId, $this->variantOf($anchor));
        $this->assertNull($this->variantOf($againstVariant));
        $this->assertNull($this->variantOf($againstObservation));
        $this->assertSame([1, 1], [CatalogProduct::count(), CatalogVariant::count()]);
    }

    public function test_later_decision_wins_between_same_different_and_ignore(): void
    {
        $anchor = $this->observe('a');
        $this->matcher()->matchObservation($anchor);
        $variantId = $this->variantOf($anchor);
        $overruled = $this->observe('b', ['name' => 'Panadol Extra 500mg Tablets']);
        $reinstated = $this->observe('c', ['name' => 'Panadol Extra 500mg Tablets']);
        $unignored = $this->observe('d', ['name' => 'Panadol Extra 500mg Tablets']);
        $this->decide('same', ['observation' => $this->key($overruled), 'variant_id' => $variantId], '2026-12-01 10:00:00');
        $this->decide('different', ['a' => ['observation' => $this->key($overruled)], 'b' => ['variant_id' => $variantId]], '2026-12-02 10:00:00');
        $this->decide('different', ['a' => ['observation' => $this->key($reinstated)], 'b' => ['variant_id' => $variantId]], '2026-12-01 10:00:00');
        $this->decide('same', ['observation' => $this->key($reinstated), 'variant_id' => $variantId], '2026-12-02 10:00:00');
        $this->decide('ignore', ['observation' => $this->key($unignored)], '2026-12-01 10:00:00');
        $this->decide('same', ['observation' => $this->key($unignored), 'variant_id' => $variantId], '2026-12-02 10:00:00');

        $this->matcher()->rebuild();

        $this->assertNull($this->variantOf($overruled));
        $this->assertSame($variantId, $this->variantOf($reinstated));
        $this->assertSame($variantId, $this->variantOf($unignored));
    }

    public function test_ignore_excludes_observation(): void
    {
        $observation = $this->observe('a');
        $this->decide('ignore', ['observation' => $this->key($observation)]);

        $match = $this->matcher()->matchObservation($observation);

        $this->assertSame(['none', null], [$match->confidence, $match->variant_id]);
        $this->assertSame([0, 0], [CatalogProduct::count(), CatalogVariant::count()]);
    }

    public function test_decision_for_purged_observation_or_merged_variant_still_resolves_without_error(): void
    {
        $survivorFamily = $this->family();
        $survivor = $this->variant($survivorFamily);
        $absorbed = $this->variant($survivorFamily, ['pack_size' => '12', 'barcode' => '6150987654322']);
        $absorbed->update(['merged_into_id' => $survivor->id, 'status' => 'merged']);
        $observation = $this->observe('a', ['name' => 'Panadol Extra 500mg Tablets']);
        $purged = ['store_id' => $this->storeId('gone'), 'store_product_id' => '00000000-0000-0000-0000-000000000001'];
        $this->decide('same', ['observation' => $purged, 'variant_id' => $survivor->id]);
        $this->decide('different', ['a' => ['observation' => $purged], 'b' => ['observation' => $this->key($observation)]]);
        $this->decide('ignore', ['observation' => $purged]);
        $this->decide('same', ['observation' => $this->key($observation), 'variant_id' => $absorbed->id]);
        $this->decide('same', ['observation' => $this->key($this->observe('b')), 'variant_id' => '00000000-0000-0000-0000-00000000dead']);

        $this->matcher()->rebuild();

        $this->assertSame($survivor->id, $this->variantOf($observation));
        $this->assertSame(5, CatalogDecision::count());
    }

    public function test_rebuild_three_times_leaves_counts_and_associations_identical(): void
    {
        $this->family(['brand' => 'Amoxil', 'generic_name' => 'Amoxicillin', 'strength' => '250mg', 'dosage_form' => 'Capsule']);
        $this->variant($this->family(), ['barcode' => self::BARCODE]);
        $this->observe('a', ['name' => 'Panadol Extra 500mg Tablets']);
        $this->observe('a', ['name' => 'Ibuprofen', 'generic_name' => null, 'strength' => null, 'dosage_form' => null, 'pack_size' => null]);
        $this->observe('b', ['name' => 'Ibuprofen', 'generic_name' => null, 'strength' => null, 'dosage_form' => null, 'pack_size' => null]);
        $this->observe('a', ['name' => 'Zinnat 250mg Tablets', 'generic_name' => 'Cefuroxime', 'strength' => '250mg']);
        $this->observe('b', ['name' => 'ZINNAT 250MG TAB', 'generic_name' => 'Cefuroxime', 'strength' => '250mg', 'pack_size' => '24']);
        $this->observe('c', ['name' => 'Panadol 1000mg Tablets', 'strength' => '1000mg', 'barcode' => self::BARCODE]);
        $this->observe('c', ['name' => 'Gone 5mg Tablets', 'generic_name' => 'Gone', 'strength' => '5mg']);
        $ignored = $this->observe('d', ['name' => 'Ignored 5mg Tablets']);
        $this->decide('ignore', ['observation' => $this->key($ignored)]);
        $this->matchAll();
        CatalogObservation::where('name', 'Gone 5mg Tablets')->update(['removed_at' => now()]);
        $this->matcher()->rebuild();
        $baseline = $this->snapshot();

        foreach (range(1, 3) as $run) {
            $this->matcher()->rebuild();
            $this->assertSame($baseline, $this->snapshot(), "Rebuild {$run} changed the catalog.");
        }
        $this->assertSame(5, CatalogProduct::count());
        $this->assertSame(1, CatalogProduct::where('status', 'archived')->count());
    }

    public function test_refresh_then_rebuild_creates_no_duplicate_families_or_variants(): void
    {
        $owner = User::create(['first_name' => 'O', 'last_name' => 'A', 'email' => 'o@dumosrx.com', 'password' => bcrypt('x'), 'role' => 'store_owner']);
        foreach (['a', 'b'] as $slug) {
            $store = Store::create(['user_id' => $owner->id, 'name' => $slug, 'store_slug' => $slug, 'device_id' => 'WEB-'.$slug]);
            foreach ([['Panadol 500mg Tablets', '12'], ['Panadol 500mg Tablets', '24'], ['Amoxil 250mg Capsules', '10x10']] as [$name, $pack]) {
                Product::create(['user_id' => $owner->id, 'store_id' => $store->id, 'name' => $name, 'strength' => preg_replace('/^\D+(\d+mg).*$/', '$1', $name), 'dosage_form' => str_contains($name, 'Caps') ? 'Capsule' : 'Tablet', 'pack_size' => $pack, 'selling_price' => 100, 'default_cost_price' => 50]);
            }
        }
        $refresher = app(CatalogObservationRefresher::class);

        $refresher->refresh();
        $this->matchAll();
        $after = [CatalogProduct::count(), CatalogVariant::count()];
        $this->matcher()->rebuild();
        $refresher->refresh(true);
        $this->matchAll();
        $this->matcher()->rebuild();

        $this->assertSame([2, 3], $after);
        $this->assertSame($after, [CatalogProduct::count(), CatalogVariant::count()]);
        $this->assertSame(6, CatalogMatch::whereNotNull('variant_id')->count());
        $this->assertSame(0, CatalogProduct::where('status', '!=', 'active')->count());
    }

    public function test_rebuild_archives_orphaned_auto_entries_but_never_import_or_manual_entries(): void
    {
        $removed = $this->observe('a', ['name' => 'Orphan 5mg Tablets', 'generic_name' => 'Orphan', 'strength' => '5mg']);
        $pinned = $this->observe('a', ['name' => 'Pinned 5mg Tablets', 'generic_name' => 'Pinned', 'strength' => '5mg']);
        $this->matchAll();
        $orphanVariant = $this->variantOf($removed);
        $pinnedVariant = $this->variantOf($pinned);
        $this->decide('override', ['owner_type' => 'variant', 'owner_id' => $pinnedVariant, 'field' => 'pack_size', 'value' => '12']);
        CatalogObservation::whereIn('id', [$removed->id, $pinned->id])->update(['removed_at' => now()]);
        $import = $this->variant($this->family(['brand' => 'Imported']));
        $manual = $this->variant($this->family(['brand' => 'Manual'], 'manual'), [], 'manual');

        $this->matcher()->rebuild();

        $this->assertSame('archived', CatalogVariant::find($orphanVariant)->status);
        $this->assertSame('archived', CatalogVariant::find($orphanVariant)->family->status);
        $this->assertSame('active', CatalogVariant::find($pinnedVariant)->status);
        $this->assertSame(['active', 'active'], [$import->fresh()->status, $import->family->fresh()->status]);
        $this->assertSame(['active', 'active'], [$manual->fresh()->status, $manual->family->fresh()->status]);
        $this->assertSame(8, CatalogVariant::count() + CatalogProduct::count());

        CatalogObservation::whereKey($removed->id)->update(['removed_at' => null]);
        $this->matcher()->rebuild();

        $this->assertSame($orphanVariant, $this->variantOf($removed));
        $this->assertSame('active', CatalogVariant::find($orphanVariant)->status);
    }

    public function test_rebuild_never_deletes_decisions_or_field_values(): void
    {
        $observation = $this->observe('a');
        $this->matcher()->matchObservation($observation);
        $variant = CatalogVariant::sole();
        CatalogFieldValue::create(['owner_type' => 'variant', 'owner_id' => $variant->id, 'field' => 'pack_size', 'value' => '12 tabs', 'source' => 'You']);
        $this->decide('same', ['observation' => $this->key($observation), 'variant_id' => $variant->id]);
        $this->decide('ignore', ['observation' => $this->key($this->observe('b'))])->update(['reverted_at' => now()]);
        CatalogObservation::whereKey($observation->id)->update(['removed_at' => now()]);
        $values = CatalogFieldValue::orderBy('id')->get()->toArray();
        $decisions = CatalogDecision::orderBy('id')->get()->toArray();

        $this->matcher()->rebuild();
        $this->matcher()->rebuild();

        $this->assertSame($values, CatalogFieldValue::orderBy('id')->get()->toArray());
        $this->assertSame($decisions, CatalogDecision::orderBy('id')->get()->toArray());
        $this->assertSame(1, CatalogVariant::count());
    }

    public function test_matching_never_touches_store_tables(): void
    {
        $owner = User::create(['first_name' => 'O', 'last_name' => 'A', 'email' => 'o@dumosrx.com', 'password' => bcrypt('x'), 'role' => 'store_owner']);
        $store = Store::create(['user_id' => $owner->id, 'name' => 'a', 'store_slug' => 'a', 'device_id' => 'WEB-a']);
        Product::create(['user_id' => $owner->id, 'store_id' => $store->id, 'name' => 'Panadol 500mg', 'strength' => '500mg', 'selling_price' => 100, 'default_cost_price' => 50]);
        app(CatalogObservationRefresher::class)->refresh();
        $this->decide('ignore', ['observation' => ['store_id' => $store->id, 'store_product_id' => 'missing']]);
        $sql = [];

        $this->assertStoreTablesUntouched(function () use (&$sql) {
            DB::flushQueryLog();
            DB::enableQueryLog();
            $this->matchAll();
            $this->matcher()->rebuild();
            $sql = array_column(DB::getQueryLog(), 'query');
            DB::disableQueryLog();
        });

        $this->assertSame(1, CatalogMatch::whereNotNull('variant_id')->count());
        $touched = collect($this->guardedStoreTables())->filter(fn ($table) => collect($sql)->contains(fn ($s) => preg_match('/["`]'.preg_quote($table, '/').'["`]/', $s)));
        $this->assertSame([], $touched->values()->all());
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
