<?php

namespace Tests\Feature\Catalog;

use App\Models\Catalog\CatalogDecision;
use App\Models\Catalog\CatalogMatch;
use App\Models\Catalog\CatalogObservation;
use App\Models\Catalog\CatalogProduct;
use App\Models\Catalog\CatalogVariant;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Concerns\BuildsCatalogEntries;
use Tests\Concerns\MakesCatalogDecisions;
use Tests\TestCase;

class CatalogBulkUndoSafetyTest extends TestCase
{
    use BuildsCatalogEntries;
    use MakesCatalogDecisions;
    use RefreshDatabase;

    private CatalogObservation $anchor;

    protected function setUp(): void
    {
        parent::setUp();
        Sanctum::actingAs(User::find($this->admin()));
        $this->anchor = $this->observe('anchor');
        $this->matcher()->matchObservation($this->anchor);
    }

    private function extra(string $store, string $name = 'Panadol Extra 500mg Tablets'): CatalogObservation
    {
        $observation = $this->observe($store, ['name' => $name]);
        $this->matcher()->matchObservation($observation);

        return $observation;
    }

    private function keepSeparate(array $observations)
    {
        return $this->postJson('/api/v1/admin/catalog/decisions/bulk', ['action' => 'keep_separate', 'items' => array_map(fn ($o) => $this->key($o), $observations)])->assertOk();
    }

    private function undo(string $batch)
    {
        return $this->deleteJson('/api/v1/admin/catalog/decisions/batches/'.$batch)->assertOk();
    }

    public function test_entries_another_store_joined_survive_the_undo(): void
    {
        [$a, $b] = [$this->extra('a'), $this->extra('b')];
        $batch = $this->keepSeparate([$a])->json('batch_id');
        $variant = $this->variantOf($a);
        $this->matcher()->matchObservation($b);
        $this->assertSame($variant, $this->variantOf($b));

        $this->undo($batch);

        $this->assertNotNull(CatalogVariant::find($variant));
        $this->assertNotNull(CatalogProduct::find(CatalogVariant::find($variant)->catalog_product_id));
        $this->assertSame([$variant, 'high'], [$this->variantOf($b), CatalogMatch::find($b->id)->confidence]);
    }

    public static function laterDecisions(): array
    {
        return [['same'], ['override'], ['archive']];
    }

    #[DataProvider('laterDecisions')]
    public function test_entries_a_later_decision_references_survive_the_undo(string $kind): void
    {
        $a = $this->extra('a');
        $batch = $this->keepSeparate([$a])->json('batch_id');
        $variant = CatalogVariant::find($this->variantOf($a));
        $family = $variant->catalog_product_id;
        $other = $this->extra('o', 'Panadol Max 500mg Tablets');
        $later = match ($kind) {
            'same' => $this->decisions()->same($this->key($other), $variant->id, $this->admin()),
            'override' => $this->decisions()->override('variant', $variant->id, 'barcode', '6150123456780', $this->admin()),
            'archive' => $this->decisions()->archive('variant', $variant->id, $this->admin()),
        };

        $this->undo($batch);

        $this->assertNotNull(CatalogVariant::find($variant->id));
        $this->assertNotNull(CatalogProduct::find($family));
        $this->assertNull($later->fresh()->reverted_at);
        $this->decisions()->revert($later->id, $this->admin());
        $this->assertNotNull(CatalogVariant::find($variant->id));
    }

    public function test_a_merge_involving_the_new_family_stays_untouched_and_undoable(): void
    {
        $a = $this->extra('a');
        $batch = $this->keepSeparate([$a])->json('batch_id');
        $new = CatalogVariant::find($this->variantOf($a))->catalog_product_id;
        $survivor = CatalogVariant::find($this->variantOf($this->anchor))->catalog_product_id;
        $merge = $this->decisions()->mergeFamilies($new, $survivor, $this->admin());

        $this->undo($batch);

        $this->assertNotNull(CatalogProduct::find($new));
        $this->assertSame($survivor, CatalogProduct::find($new)->merged_into_id);
        $this->assertNull($merge->fresh()->reverted_at);
        $this->decisions()->revert($merge->id, $this->admin());
        $this->assertNull(CatalogProduct::find($new)->merged_into_id);
    }

    public static function orders(): array
    {
        return [['creator first'], ['other first']];
    }

    #[DataProvider('orders')]
    public function test_partial_revert_in_either_order_leaves_no_orphaned_entries(string $order): void
    {
        [$a, $b] = [$this->extra('a'), $this->extra('b')];
        $before = $this->snapshot();
        $batch = $this->keepSeparate([$a, $b])->json('batch_id');
        $this->assertSame($this->variantOf($a), $this->variantOf($b));
        $creator = CatalogDecision::where('target->created->variant_id', '!=', null)->sole();
        $other = CatalogDecision::where('id', '!=', $creator->id)->where('target->batch_id', $batch)->sole();

        $this->decisions()->revert(($order === 'creator first' ? $creator : $other)->id, $this->admin());
        $this->undo($batch);

        $this->assertSame($before, $this->snapshot());
    }
}
