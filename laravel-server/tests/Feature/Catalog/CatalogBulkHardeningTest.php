<?php

namespace Tests\Feature\Catalog;

use App\Models\Catalog\CatalogDecision;
use App\Models\Catalog\CatalogMatch;
use App\Models\Catalog\CatalogObservation;
use App\Models\Catalog\CatalogProduct;
use App\Models\Catalog\CatalogVariant;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Schema;
use Laravel\Sanctum\Sanctum;
use Tests\Concerns\BuildsCatalogEntries;
use Tests\Concerns\MakesCatalogDecisions;
use Tests\TestCase;

class CatalogBulkHardeningTest extends TestCase
{
    use BuildsCatalogEntries;
    use MakesCatalogDecisions;
    use RefreshDatabase;

    private const URL = '/api/v1/admin/catalog/decisions/bulk';

    private CatalogObservation $anchor;

    protected function setUp(): void
    {
        parent::setUp();
        Sanctum::actingAs(User::find($this->admin()));
        $this->anchor = $this->observe('anchor');
        $this->matcher()->matchObservation($this->anchor);
    }

    private function extra(string $store): CatalogObservation
    {
        $observation = $this->observe($store, ['name' => 'Panadol Extra 500mg Tablets']);
        $this->matcher()->matchObservation($observation);

        return $observation;
    }

    private function bulk(string $action, array $observations, array $extra = [])
    {
        return $this->postJson(self::URL, ['action' => $action, 'items' => array_map(fn ($o) => $this->key($o), $observations)] + $extra);
    }

    public function test_the_same_observation_in_different_uuid_casing_is_a_duplicate(): void
    {
        $a = $this->extra('b');
        $key = $this->key($a);
        $upper = ['store_id' => strtoupper($key['store_id']), 'store_product_id' => strtoupper($key['store_product_id'])];
        $mixed = ['store_id' => $key['store_id'], 'store_product_id' => strtoupper($key['store_product_id'])];

        foreach ([$upper, $mixed] as $variant) {
            $response = $this->postJson(self::URL, ['action' => 'ignore', 'items' => [$key, $variant]]);
            $this->assertSame('duplicate_items', $response->assertStatus(422)->json('code'));
        }
        $this->assertSame(0, CatalogDecision::count());
    }

    public function test_confirm_skips_a_target_variant_that_is_archived_or_whose_family_is(): void
    {
        $a = $this->extra('b');
        $archivedVariant = $this->variant($this->family(['brand' => 'Imported']));
        $archivedVariant->update(['status' => 'archived']);
        $archivedFamily = $this->family(['brand' => 'Other']);
        $inside = $this->variant($archivedFamily);
        $archivedFamily->update(['status' => 'archived']);

        foreach ([$archivedVariant, $inside] as $target) {
            $response = $this->bulk('confirm', [$a], ['variant_id' => $target->id])->assertOk();
            $this->assertSame([0, null, 'no_candidate'], [$response->json('applied'), $response->json('batch_id'), $response->json('skipped.0.reason')]);
        }
        $this->assertSame(0, CatalogDecision::count());
    }

    public function test_confirm_skips_a_row_whose_only_candidate_is_archived(): void
    {
        $a = $this->extra('b');
        CatalogVariant::find($this->variantOf($this->anchor))->update(['status' => 'archived']);

        $response = $this->bulk('confirm', [$a])->assertOk();

        $this->assertSame([0, 'no_candidate'], [$response->json('applied'), $response->json('skipped.0.reason')]);
    }

    public function test_keep_separate_skips_a_row_that_would_land_in_a_family_archived_by_decision(): void
    {
        $a = $this->extra('b');
        $family = $this->familyFor($a);
        $this->decisions()->archive('family', $family->id, $this->admin());
        CatalogMatch::find($a->id)->update(['confidence' => 'possible', 'variant_id' => null]);

        $response = $this->bulk('keep_separate', [$a])->assertOk();

        $this->assertSame([0, null, 'no_candidate'], [$response->json('applied'), $response->json('batch_id'), $response->json('skipped.0.reason')]);
        $this->assertSame('archived', $family->fresh()->status);
    }

    public function test_a_failing_missing_counts_refresh_still_returns_the_batch_and_its_undo(): void
    {
        $a = $this->extra('b');
        Schema::drop('nafdac_products');

        $batch = $this->bulk('ignore', [$a])->assertOk()->json('batch_id');
        $this->assertNotNull($batch);

        $this->deleteJson('/api/v1/admin/catalog/decisions/batches/'.$batch)->assertOk()->assertJsonPath('batch_id', $batch);
    }

    public function test_undo_keeps_a_batch_created_variant_that_later_got_nafdac_data(): void
    {
        $a = $this->extra('a');
        $batch = $this->bulk('keep_separate', [$a])->json('batch_id');
        $variant = CatalogVariant::find($this->variantOf($a));
        $this->assertNotNull(CatalogDecision::where('target->batch_id', $batch)->first()->target['created']['variant_id'] ?? null);
        $variant->update(['greenbook_product_id' => 'GB-1']);

        $this->deleteJson('/api/v1/admin/catalog/decisions/batches/'.$batch)->assertOk();

        $this->assertNotNull(CatalogVariant::find($variant->id));
    }

    public function test_undo_keeps_batch_created_entries_that_are_no_longer_auto(): void
    {
        $a = $this->observe('a', ['name' => 'Panadol Max 500mg Tablets']);
        $this->matcher()->matchObservation($a);
        $batch = $this->bulk('keep_separate', [$a])->json('batch_id');
        $variant = CatalogVariant::find($this->variantOf($a));
        $variant->update(['origin' => 'import']);
        $variant->family->update(['origin' => 'import']);

        $this->deleteJson('/api/v1/admin/catalog/decisions/batches/'.$batch)->assertOk();

        $this->assertNotNull(CatalogVariant::find($variant->id));
        $this->assertNotNull(CatalogProduct::find($variant->catalog_product_id));
    }

    private function familyFor(CatalogObservation $observation): CatalogProduct
    {
        $this->bulk('keep_separate', [$observation])->assertOk();
        $family = CatalogVariant::find($this->variantOf($observation))->family;
        CatalogDecision::query()->delete();

        return $family;
    }
}
