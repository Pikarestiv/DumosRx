<?php

namespace Tests\Feature\Catalog;

use App\Models\Catalog\CatalogDecision;
use App\Models\Catalog\CatalogMatch;
use App\Models\Catalog\CatalogVariant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Concerns\BuildsCatalogEntries;
use Tests\Concerns\MakesCatalogDecisions;
use Tests\TestCase;

class CatalogMergeDecisionTest extends TestCase
{
    use BuildsCatalogEntries;
    use MakesCatalogDecisions;
    use RefreshDatabase;

    private function absorbedFamilyWithObservations(): array
    {
        $absorbed = $this->family();
        $absorbed12 = $this->variant($absorbed);
        $absorbed24 = $this->variant($absorbed, ['pack_size' => '24']);
        $survivor = $this->family(['brand' => 'Panadol Extra']);
        $survivor12 = $this->variant($survivor);
        $obs12 = $this->observe('a', ['name' => 'Panadol']);
        $obs24 = $this->observe('b', ['name' => 'Panadol', 'pack_size' => '24']);
        $this->matchAll();

        return [$absorbed, $absorbed12, $absorbed24, $survivor, $survivor12, $obs12, $obs24];
    }

    private function state(): array
    {
        return CatalogVariant::orderBy('id')->get(['id', 'catalog_product_id', 'merged_into_id', 'identity_key', 'status'])->toArray();
    }

    public function test_merge_families_moves_variants_and_collapses_duplicate_variants_and_undo_restores(): void
    {
        [$absorbed, $absorbed12, $absorbed24, $survivor, $survivor12, $obs12, $obs24] = $this->absorbedFamilyWithObservations();
        $this->assertSame([$absorbed12->id, $absorbed24->id], [$this->variantOf($obs12), $this->variantOf($obs24)]);
        $before = $this->state();

        $decision = $this->decisions()->mergeFamilies($absorbed->id, $survivor->id, $this->admin());

        $this->assertSame([$survivor->id, 'merged'], [$absorbed->fresh()->merged_into_id, $absorbed->fresh()->status]);
        $this->assertSame($survivor12->id, $absorbed12->fresh()->merged_into_id);
        $this->assertSame([$survivor->id, null], [$absorbed24->fresh()->catalog_product_id, $absorbed24->fresh()->merged_into_id]);
        $this->assertSame(2, CatalogVariant::where('catalog_product_id', $survivor->id)->whereNull('merged_into_id')->count());
        $this->assertSame([$survivor12->id, $absorbed24->id], [$this->variantOf($obs12), $this->variantOf($obs24)]);
        $this->assertSame(['kind' => 'families', 'absorbed_id' => $absorbed->id, 'survivor_id' => $survivor->id, 'previous_status' => 'active'], array_intersect_key($decision->target, array_flip(['kind', 'absorbed_id', 'survivor_id', 'previous_status'])));

        $this->matcher()->rebuild();
        $this->assertSame([$survivor12->id, $absorbed24->id], [$this->variantOf($obs12), $this->variantOf($obs24)]);
        $this->assertSame(3, CatalogVariant::count());

        $this->decisions()->revert($decision->id, $this->admin());

        $this->assertSame($before, $this->state());
        $this->assertSame([null, 'active'], [$absorbed->fresh()->merged_into_id, $absorbed->fresh()->status]);
        $this->assertSame([$absorbed12->id, $absorbed24->id], [$this->variantOf($obs12), $this->variantOf($obs24)]);
    }

    public function test_merge_variants_same_family_only(): void
    {
        [$absorbed, $absorbed12, $absorbed24, , $survivor12, , $obs24] = $this->absorbedFamilyWithObservations();

        $this->assertRejected(fn () => $this->decisions()->mergeVariants($absorbed24->id, $survivor12->id, $this->admin()));

        $decision = $this->decisions()->mergeVariants($absorbed24->id, $absorbed12->id, $this->admin());

        $this->assertSame(['kind' => 'variants', 'absorbed_id' => $absorbed24->id, 'survivor_id' => $absorbed12->id], array_intersect_key($decision->target, array_flip(['kind', 'absorbed_id', 'survivor_id'])));
        $this->assertSame([$absorbed12->id, 'merged'], [$absorbed24->fresh()->merged_into_id, $absorbed24->fresh()->status]);
        $this->assertSame($absorbed12->id, $this->variantOf($obs24));
        $this->assertSame($absorbed->id, $absorbed24->fresh()->catalog_product_id);

        $this->decisions()->revert($decision->id, $this->admin());

        $this->assertSame([null, 'active'], [$absorbed24->fresh()->merged_into_id, $absorbed24->fresh()->status]);
        $this->assertSame($absorbed24->id, $this->variantOf($obs24));
    }

    public function test_merge_rejects_self_and_already_merged(): void
    {
        [$absorbed, $absorbed12, $absorbed24, $survivor, $survivor12] = $this->absorbedFamilyWithObservations();
        $other = $this->family(['brand' => 'Emzor']);
        $archived = $this->family(['brand' => 'Retired']);
        $this->decisions()->archive('family', $archived->id, $this->admin());
        $missing = '00000000-0000-0000-0000-000000000000';

        $this->assertRejected(fn () => $this->decisions()->mergeFamilies($absorbed->id, $absorbed->id, $this->admin()));
        $this->assertRejected(fn () => $this->decisions()->mergeVariants($absorbed12->id, $absorbed12->id, $this->admin()));
        $this->assertRejected(fn () => $this->decisions()->mergeFamilies($archived->id, $survivor->id, $this->admin()));
        $this->assertRejected(fn () => $this->decisions()->mergeFamilies($survivor->id, $archived->id, $this->admin()));
        $this->assertRejected(fn () => $this->decisions()->mergeFamilies($missing, $survivor->id, $this->admin()));
        $this->assertRejected(fn () => $this->decisions()->mergeVariants($absorbed12->id, $missing, $this->admin()));

        $this->decisions()->mergeFamilies($absorbed->id, $survivor->id, $this->admin());

        $this->assertRejected(fn () => $this->decisions()->mergeFamilies($absorbed->id, $other->id, $this->admin()));
        $this->assertRejected(fn () => $this->decisions()->mergeFamilies($other->id, $absorbed->id, $this->admin()));
        $this->assertRejected(fn () => $this->decisions()->mergeVariants($absorbed12->id, $survivor12->id, $this->admin()));
        $this->assertRejected(fn () => $this->decisions()->mergeVariants($absorbed24->id, $absorbed12->id, $this->admin()));
        $this->assertSame(2, CatalogDecision::count());
    }

    public function test_stacked_family_merges_undo_only_newest_first(): void
    {
        [$absorbed, , , $survivor, , $obs12, $obs24] = $this->absorbedFamilyWithObservations();
        $outer = $this->family(['brand' => 'Calpol']);
        $start = $this->state();
        $placements = [$this->variantOf($obs12), $this->variantOf($obs24)];
        $inner = $this->decisions()->mergeFamilies($absorbed->id, $survivor->id, $this->admin());
        $later = $this->decisions()->mergeFamilies($survivor->id, $outer->id, $this->admin());
        $merged = $this->state();

        $this->assertRejected(fn () => $this->decisions()->revert($inner->id, $this->admin()));
        $this->assertSame($merged, $this->state());

        $this->decisions()->revert($later->id, $this->admin());
        $this->decisions()->revert($inner->id, $this->admin());

        $this->assertSame($start, $this->state());
        $this->assertSame($placements, [$this->variantOf($obs12), $this->variantOf($obs24)]);
    }

    public function test_family_merge_undo_is_rejected_after_a_later_variant_merge(): void
    {
        [$absorbed, , $absorbed24, $survivor, $survivor12] = $this->absorbedFamilyWithObservations();
        $start = $this->state();
        $family = $this->decisions()->mergeFamilies($absorbed->id, $survivor->id, $this->admin());
        $variant = $this->decisions()->mergeVariants($absorbed24->id, $survivor12->id, $this->admin());
        $merged = $this->state();

        $this->assertRejected(fn () => $this->decisions()->revert($family->id, $this->admin()));
        $this->assertSame($merged, $this->state());

        $this->decisions()->revert($variant->id, $this->admin());
        $this->decisions()->revert($family->id, $this->admin());

        $this->assertSame($start, $this->state());
    }

    public function test_rebuild_three_times_after_merge_leaves_counts_and_associations_identical(): void
    {
        [$absorbed, , , $survivor] = $this->absorbedFamilyWithObservations();
        $this->decisions()->mergeFamilies($absorbed->id, $survivor->id, $this->admin());
        $this->matcher()->rebuild();
        $first = $this->snapshot();

        $this->matcher()->rebuild();
        $this->matcher()->rebuild();

        $this->assertSame($first, $this->snapshot());
        $this->assertSame([3, 2], [CatalogVariant::count(), CatalogMatch::whereNotNull('variant_id')->count()]);
    }

    public function test_family_merge_undo_is_rejected_after_a_survivor_variant_merged_into_a_moved_one(): void
    {
        [$absorbed, , $absorbed24, $survivor] = $this->absorbedFamilyWithObservations();
        $survivor30 = $this->variant($survivor, ['pack_size' => '30']);
        $start = $this->state();
        $family = $this->decisions()->mergeFamilies($absorbed->id, $survivor->id, $this->admin());
        $variant = $this->decisions()->mergeVariants($survivor30->id, $absorbed24->id, $this->admin());
        $merged = $this->state();

        $this->assertRejected(fn () => $this->decisions()->revert($family->id, $this->admin()));
        $this->assertSame($merged, $this->state());

        $this->decisions()->revert($variant->id, $this->admin());
        $this->decisions()->revert($family->id, $this->admin());

        $this->assertSame($start, $this->state());
    }

    public function test_family_merge_undo_is_rejected_after_its_collapse_target_merged_on(): void
    {
        [$absorbed, , , $survivor, $survivor12, $obs12] = $this->absorbedFamilyWithObservations();
        $survivor30 = $this->variant($survivor, ['pack_size' => '30']);
        $start = $this->state();
        $placement = $this->variantOf($obs12);
        $family = $this->decisions()->mergeFamilies($absorbed->id, $survivor->id, $this->admin());
        $variant = $this->decisions()->mergeVariants($survivor12->id, $survivor30->id, $this->admin());
        $merged = $this->state();

        $this->assertRejected(fn () => $this->decisions()->revert($family->id, $this->admin()));
        $this->assertSame($merged, $this->state());

        $this->decisions()->revert($variant->id, $this->admin());
        $this->decisions()->revert($family->id, $this->admin());

        $this->assertSame($start, $this->state());
        $this->assertSame($placement, $this->variantOf($obs12));
    }

    public function test_chained_variant_merges_undo_only_newest_first(): void
    {
        $family = $this->family();
        $v12 = $this->variant($family);
        $v24 = $this->variant($family, ['pack_size' => '24']);
        $v30 = $this->variant($family, ['pack_size' => '30']);
        $observation = $this->observe('a', ['name' => 'Panadol']);
        $this->matchAll();
        $start = $this->state();
        $inner = $this->decisions()->mergeVariants($v12->id, $v24->id, $this->admin());
        $outer = $this->decisions()->mergeVariants($v24->id, $v30->id, $this->admin());
        $this->assertSame($v30->id, $this->variantOf($observation));
        $merged = $this->state();

        $this->assertRejected(fn () => $this->decisions()->revert($inner->id, $this->admin()));
        $this->assertSame($merged, $this->state());

        $this->decisions()->revert($outer->id, $this->admin());
        $this->decisions()->revert($inner->id, $this->admin());

        $this->assertSame($start, $this->state());
        $this->assertSame($v12->id, $this->variantOf($observation));
    }
}
