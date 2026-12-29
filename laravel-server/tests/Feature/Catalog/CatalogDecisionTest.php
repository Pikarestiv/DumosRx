<?php

namespace Tests\Feature\Catalog;

use App\Models\ActivityLog;
use App\Models\Catalog\CatalogAuditLog;
use App\Models\Catalog\CatalogDecision;
use App\Models\Catalog\CatalogFieldValue;
use App\Models\Catalog\CatalogMatch;
use App\Models\Catalog\CatalogObservation;
use App\Models\Catalog\CatalogProduct;
use App\Models\Catalog\CatalogVariant;
use App\Models\Product;
use App\Models\Store;
use App\Models\User;
use App\Services\Catalog\CatalogFieldResolver;
use App\Services\Catalog\CatalogObservationRefresher;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use PHPUnit\Framework\AssertionFailedError;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Concerns\BuildsCatalogEntries;
use Tests\Concerns\MakesCatalogDecisions;
use Tests\TestCase;

class CatalogDecisionTest extends TestCase
{
    use BuildsCatalogEntries;
    use MakesCatalogDecisions;
    use RefreshDatabase;

    private const PRICE = 4321;

    private function storeProducts(): array
    {
        $owner = User::create(['first_name' => 'O', 'last_name' => 'A', 'email' => 'o@dumosrx.com', 'password' => bcrypt('x'), 'role' => 'store_owner']);
        $store = Store::create(['user_id' => $owner->id, 'name' => 'a', 'store_slug' => 'a', 'device_id' => 'WEB-a']);
        $products = [];
        foreach ([['Panadol 500mg Tablets', '12', 'Tablet'], ['Panadol 500mg Tablets', '24', 'Tablet'], ['Panadol Extra 500mg Tablets', '12', 'Tablet'], ['Amoxil 250mg Capsules', '10x10', 'Capsule']] as [$name, $pack, $form]) {
            $products[] = Product::create(['user_id' => $owner->id, 'store_id' => $store->id, 'name' => $name, 'generic_name' => 'Paracetamol', 'strength' => preg_replace('/^\D+(\d+mg).*$/', '$1', $name), 'dosage_form' => $form, 'pack_size' => $pack, 'selling_price' => self::PRICE, 'default_cost_price' => self::PRICE]);
        }
        app(CatalogObservationRefresher::class)->refresh();

        return array_map(fn (Product $p) => CatalogObservation::where('store_product_id', $p->id)->sole(), $products);
    }

    public static function operations(): array
    {
        return array_map(fn ($op) => [$op], ['override' => 'override', 'mergeFamilies' => 'mergeFamilies', 'mergeVariants' => 'mergeVariants', 'archive' => 'archive', 'same' => 'same', 'different' => 'different', 'ignore' => 'ignore', 'revert' => 'revert']);
    }

    #[DataProvider('operations')]
    public function test_every_decision_and_revert_leaves_store_tables_untouched(string $operation): void
    {
        [$pack12, $pack24] = $this->storeProducts();
        $variant12 = CatalogVariant::find($this->variantOf($pack12));
        $variant24 = $this->variantOf($pack24);
        $imported = $this->family(['brand' => 'Imported']);
        $admin = $this->admin();
        $same = $operation === 'revert' ? $this->decisions()->same($this->key($pack12), $variant24, $this->admin()) : null;

        $this->assertStoreTablesUntouched(fn () => match ($operation) {
            'override' => $this->decisions()->override('variant', $variant12->id, 'barcode', '6150123456780', $this->admin()),
            'mergeFamilies' => $this->decisions()->mergeFamilies($imported->id, $variant12->catalog_product_id, $this->admin()),
            'mergeVariants' => $this->decisions()->mergeVariants($variant24, $variant12->id, $this->admin()),
            'archive' => $this->decisions()->archive('family', $variant12->catalog_product_id, $this->admin()),
            'same' => $this->decisions()->same($this->key($pack12), $variant24, $this->admin()),
            'different' => $this->decisions()->different($this->key($pack12), $this->key($pack24), $this->admin()),
            'ignore' => $this->decisions()->ignore($this->key($pack12), $this->admin()),
            'revert' => $this->decisions()->revert($same->id, $this->admin()),
        });

        $this->assertSame(1, CatalogDecision::count());
    }

    public function test_same_decision_forces_grouping_and_revert_restores_matcher_result(): void
    {
        $anchor = $this->observe('a');
        $this->matcher()->matchObservation($anchor);
        $extra = $this->observe('b', ['name' => 'Panadol Extra 500mg Tablets']);
        $this->matcher()->matchObservation($extra);
        $before = CatalogMatch::find($extra->id)->only(['variant_id', 'confidence', 'differences']);

        $decision = $this->decisions()->same($this->key($extra), $this->variantOf($anchor), $this->admin());

        $this->assertSame(['same', ['observation' => $this->key($extra), 'variant_id' => $this->variantOf($anchor)]], [$decision->type, $decision->target]);
        $this->assertSame([$this->variantOf($anchor), 'high'], [$this->variantOf($extra), CatalogMatch::find($extra->id)->confidence]);

        $this->decisions()->revert($decision->id, $this->admin());

        $this->assertSame('possible', $before['confidence']);
        $this->assertSame($before, CatalogMatch::find($extra->id)->only(['variant_id', 'confidence', 'differences']));
        $this->assertNotNull($decision->fresh()->reverted_at);
    }

    public function test_different_decision_blocks_and_revert_restores(): void
    {
        $first = $this->observe('a');
        $second = $this->observe('b');
        $third = $this->observe('c');
        $this->matchAll();
        $shared = $this->variantOf($first);
        $this->assertSame([$shared, $shared], [$this->variantOf($second), $this->variantOf($third)]);

        $pair = $this->decisions()->different($this->key($first), $this->key($second), $this->admin());
        $byVariant = $this->decisions()->different($this->key($third), ['variant_id' => $shared], $this->admin());

        $this->assertSame(['a' => ['observation' => $this->key($first)], 'b' => ['observation' => $this->key($second)]], $pair->target);
        $this->assertSame(['a' => ['observation' => $this->key($third)], 'b' => ['variant_id' => $shared]], $byVariant->target);
        $this->assertNotSame($this->variantOf($first), $this->variantOf($second));
        $this->assertNotNull($this->variantOf($first));
        $this->assertNotSame($shared, $this->variantOf($third));
        $this->assertNotNull($this->variantOf($third));

        $this->decisions()->revert($pair->id, $this->admin());
        $this->decisions()->revert($byVariant->id, $this->admin());

        $this->assertSame([$shared, $shared, $shared], [$this->variantOf($first), $this->variantOf($second), $this->variantOf($third)]);
    }

    public function test_ignore_excludes_and_revert_restores(): void
    {
        $observation = $this->observe('a');
        $this->matcher()->matchObservation($observation);
        $variant = $this->variantOf($observation);

        $decision = $this->decisions()->ignore($this->key($observation), $this->admin());

        $this->assertSame(['observation' => $this->key($observation)], $decision->target);
        $this->assertSame([null, 'none', ['decision' => 'ignore']], array_values(CatalogMatch::find($observation->id)->only(['variant_id', 'confidence', 'differences'])));

        $this->decisions()->revert($decision->id, $this->admin());

        $this->assertSame([$variant, 'high'], [$this->variantOf($observation), CatalogMatch::find($observation->id)->confidence]);
    }

    public function test_override_beats_nafdac_and_second_override_replaces_first_not_conflicts(): void
    {
        $family = $this->family(['manufacturer' => 'GSK']);
        CatalogFieldValue::create(['owner_type' => 'product', 'owner_id' => $family->id, 'field' => 'manufacturer', 'value' => 'GSK Nigeria', 'source' => 'NAFDAC']);
        $resolved = fn () => app(CatalogFieldResolver::class)->resolve($family->fresh())['manufacturer'];

        $first = $this->decisions()->override('family', $family->id, 'manufacturer', 'Emzor', $this->admin());
        $second = $this->decisions()->override('family', $family->id, 'manufacturer', 'Fidson', $this->admin());

        $this->assertSame(['resolved', 'Fidson', 'You'], [$resolved()['state'], $resolved()['value'], $resolved()['source']]);
        $this->assertSame(['Fidson'], CatalogFieldValue::where(['owner_id' => $family->id, 'source' => 'You'])->pluck('value')->all());
        $this->assertSame('Fidson', $family->fresh()->manufacturer);
        $this->assertSame(['owner_type' => 'family', 'owner_id' => $family->id, 'field' => 'manufacturer', 'value' => 'Fidson', 'previous_value' => 'Emzor', 'previous_column' => 'Emzor'], $second->target);
        $this->assertRejected(fn () => $this->decisions()->revert($first->id, $this->admin()));

        $this->decisions()->revert($second->id, $this->admin());
        $this->assertSame(['resolved', 'Emzor', 'You'], [$resolved()['state'], $resolved()['value'], $resolved()['source']]);

        $this->decisions()->revert($first->id, $this->admin());
        $this->assertSame(['resolved', 'GSK Nigeria', 'NAFDAC'], [$resolved()['state'], $resolved()['value'], $resolved()['source']]);
        $this->assertSame(0, CatalogFieldValue::where('source', 'You')->count());
        $this->assertSame('GSK', $family->fresh()->manufacturer);

        $this->decisions()->override('family', $family->id, 'brand', 'Amoxil', $this->admin());
        $this->assertSame('amoxil', $family->fresh()->name_key);
    }

    public function test_override_rejects_unknown_field(): void
    {
        $family = $this->family();
        $variant = $this->variant($family);

        $this->assertRejected(fn () => $this->decisions()->override('family', $family->id, 'selling_price', '100', $this->admin()));
        $this->assertRejected(fn () => $this->decisions()->override('family', $family->id, 'pack_size', '24', $this->admin()));
        $this->assertRejected(fn () => $this->decisions()->override('variant', $variant->id, 'brand', 'X', $this->admin()));
        $this->assertRejected(fn () => $this->decisions()->override('store', $family->id, 'brand', 'X', $this->admin()));
        $this->assertRejected(fn () => $this->decisions()->override('family', '00000000-0000-0000-0000-000000000000', 'brand', 'X', $this->admin()));
        $this->assertSame(0, CatalogFieldValue::count());
    }

    public function test_archive_hides_entry_but_not_store_data_and_revert(): void
    {
        $observation = $this->observe('a');
        $this->matcher()->matchObservation($observation);
        $variant = CatalogVariant::find($this->variantOf($observation));
        $match = CatalogMatch::find($observation->id)->only(['variant_id', 'confidence']);

        $family = $this->decisions()->archive('family', $variant->catalog_product_id, $this->admin());
        $single = $this->decisions()->archive('variant', $variant->id, $this->admin());
        $this->matcher()->matchObservation($this->observe('b'));
        $this->matcher()->rebuild();

        $this->assertSame(['archived', 'archived'], [$variant->fresh()->status, $variant->family->fresh()->status]);
        $this->assertSame($match, CatalogMatch::find($observation->id)->only(['variant_id', 'confidence']));
        $this->assertSame(2, CatalogObservation::count());
        $this->assertRejected(fn () => $this->decisions()->archive('variant', $variant->id, $this->admin()));

        $this->decisions()->revert($single->id, $this->admin());
        $this->decisions()->revert($family->id, $this->admin());

        $this->assertSame(['active', 'active'], [$variant->fresh()->status, $variant->family->fresh()->status]);
    }

    public function test_decisions_survive_rebuild_and_refresh(): void
    {
        [$pack12, , $extra, $amoxil] = $this->storeProducts();
        $variant = $this->variantOf($pack12);
        $family = CatalogVariant::find($variant)->catalog_product_id;
        $this->decisions()->same($this->key($extra), $variant, $this->admin());
        $this->decisions()->ignore($this->key($amoxil), $this->admin());
        $this->decisions()->override('family', $family, 'manufacturer', 'Emzor', $this->admin());
        $this->decisions()->archive('family', $family, $this->admin());
        Product::whereKey($extra->store_product_id)->update(['name' => 'Panadol Extra 500mg Caplets', 'updated_at' => now()->addMinute()]);

        $this->matcher()->rebuild();
        app(CatalogObservationRefresher::class)->refresh();
        app(CatalogObservationRefresher::class)->refresh(true);
        $this->matcher()->rebuild();

        $this->assertSame('Panadol Extra 500mg Caplets', $extra->fresh()->name);
        $this->assertSame($variant, $this->variantOf($extra));
        $this->assertSame([null, 'none'], [$this->variantOf($amoxil), CatalogMatch::find($amoxil->id)->confidence]);
        $this->assertSame('Emzor', app(CatalogFieldResolver::class)->resolve(CatalogProduct::find($family))['manufacturer']['value']);
        $this->assertSame('archived', CatalogProduct::find($family)->status);
        $this->assertSame(4, CatalogDecision::whereNull('reverted_at')->count());
    }

    public function test_each_operation_writes_catalog_audit_rows_without_prices(): void
    {
        [$pack12, $pack24] = $this->storeProducts();
        $variant12 = CatalogVariant::find($this->variantOf($pack12));
        $variant24 = $this->variantOf($pack24);
        $service = $this->decisions();
        ActivityLog::create(['user_id' => $this->admin(), 'action' => 'LOGIN', 'description' => 'Signed in']);
        $made = [];
        $this->assertStoreTablesUntouched(function () use ($service, $pack12, $pack24, $variant12, $variant24, &$made) {
            $made = [
                $service->same($this->key($pack12), $variant24, $this->admin()),
                $service->different($this->key($pack12), $this->key($pack24), $this->admin()),
                $service->ignore($this->key($pack12), $this->admin()),
                $service->override('variant', $variant12->id, 'pack_size', '12 tabs', $this->admin()),
                $service->archive('family', $this->family(['brand' => 'Retired'])->id, $this->admin()),
                $service->mergeFamilies($this->family(['brand' => 'Imported'])->id, $variant12->catalog_product_id, $this->admin()),
                $service->mergeVariants($variant24, $variant12->id, $this->admin()),
            ];
            $service->revert($made[0]->id, $this->admin());
        });

        $logs = CatalogAuditLog::all();
        $actions = ['CATALOG_SAME', 'CATALOG_DIFFERENT', 'CATALOG_IGNORE', 'CATALOG_OVERRIDE', 'CATALOG_ARCHIVE', 'CATALOG_MERGE_FAMILIES', 'CATALOG_MERGE_VARIANTS'];
        $expected = collect($made)->map(fn ($d, $i) => [$actions[$i], $d->id, $d->type])->push(['CATALOG_REVERT', $made[0]->id, 'same']);
        $actual = $logs->map(fn ($r) => [$r->action, $r->subject_id, $r->properties['type']]);
        $this->assertEqualsCanonicalizing($expected->all(), $actual->all());
        $this->assertSame([$this->admin()], $logs->pluck('actor_id')->unique()->values()->all());
        $this->assertSame(['catalog_decision'], $logs->pluck('subject_type')->unique()->values()->all());
        $this->assertSame([null], $logs->pluck('batch_id')->unique()->values()->all());
        $serialized = $logs->toJson();
        $this->assertFalse($logs->contains(fn ($r) => collect($r->properties)->flatten()->contains(self::PRICE)));
        $this->assertStringNotContainsStringIgnoringCase('price', $serialized);
        $this->assertStringNotContainsString('o@dumosrx.com', $serialized);
    }

    public function test_store_table_guard_catches_every_activity_log_change(): void
    {
        $existing = ActivityLog::create(['user_id' => $this->admin(), 'action' => 'LOGIN', 'description' => 'Signed in']);
        $violations = [
            fn () => $existing->update(['description' => 'Edited']),
            fn () => $existing->delete(),
            fn () => ActivityLog::create(['user_id' => $this->admin(), 'action' => 'LOGIN']),
            fn () => ActivityLog::create(['user_id' => $this->admin(), 'action' => 'CATALOG_SAME', 'store_id' => $this->storeId('a')]),
            fn () => ActivityLog::create(['user_id' => $this->admin(), 'action' => 'CATALOG_SAME']),
        ];

        foreach ($violations as $violation) {
            DB::beginTransaction();
            try {
                $this->assertStoreTablesUntouched($violation);
                $caught = false;
            } catch (AssertionFailedError) {
                $caught = true;
            } finally {
                DB::rollBack();
            }
            $this->assertTrue($caught, 'The guard let an activity_logs change through.');
        }
    }

    public function test_revert_twice_is_rejected(): void
    {
        $observation = $this->observe('a');
        $decision = $this->decisions()->ignore($this->key($observation), $this->admin());
        $this->decisions()->revert($decision->id, $this->admin());
        $revertedAt = $decision->fresh()->reverted_at;

        $this->assertRejected(fn () => $this->decisions()->revert($decision->id, $this->admin()));
        $this->assertRejected(fn () => $this->decisions()->revert('00000000-0000-0000-0000-000000000000', $this->admin()));

        $this->assertEquals($revertedAt, $decision->fresh()->reverted_at);
        $this->assertSame(1, CatalogAuditLog::where('action', 'CATALOG_REVERT')->count());
    }

    public function test_same_decision_reactivates_orphan_archived_variant(): void
    {
        $orphaned = $this->observe('a');
        $this->matcher()->matchObservation($orphaned);
        $variant = $this->variantOf($orphaned);
        $orphaned->update(['removed_at' => now()]);
        $this->matcher()->rebuild();
        $this->assertSame('archived', CatalogVariant::find($variant)->status);
        $newcomer = $this->observe('b', ['name' => 'Panadol Extra 500mg Tablets']);

        $this->decisions()->same($this->key($newcomer), $variant, $this->admin());

        $this->assertSame($variant, $this->variantOf($newcomer));
        $this->assertSame(['active', 'active'], [CatalogVariant::find($variant)->status, CatalogVariant::find($variant)->family->status]);
    }
}
