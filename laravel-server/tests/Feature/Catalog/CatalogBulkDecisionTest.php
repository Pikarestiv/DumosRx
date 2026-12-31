<?php

namespace Tests\Feature\Catalog;

use App\Models\Catalog\CatalogAuditLog;
use App\Models\Catalog\CatalogDecision;
use App\Models\Catalog\CatalogMatch;
use App\Models\Catalog\CatalogObservation;
use App\Models\Catalog\CatalogVariant;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\Concerns\BuildsCatalogEntries;
use Tests\Concerns\MakesCatalogDecisions;
use Tests\TestCase;

class CatalogBulkDecisionTest extends TestCase
{
    use BuildsCatalogEntries;
    use MakesCatalogDecisions;
    use RefreshDatabase;

    private const URL = '/api/v1/admin/catalog/decisions/bulk';

    private const BATCH_URL = '/api/v1/admin/catalog/decisions/batches/';

    private CatalogObservation $anchor;

    protected function setUp(): void
    {
        parent::setUp();
        Sanctum::actingAs(User::find($this->admin()));
        $this->anchor = $this->observe('anchor');
        $this->matcher()->matchObservation($this->anchor);
    }

    private function extra(string $store, array $fields = []): CatalogObservation
    {
        $observation = $this->observe($store, $fields + ['name' => 'Panadol Extra 500mg Tablets']);
        $this->matcher()->matchObservation($observation);

        return $observation;
    }

    private function bulk(string $action, array $observations, array $extra = [])
    {
        return $this->postJson(self::URL, ['action' => $action, 'items' => array_map(fn ($o) => $this->key($o), $observations)] + $extra);
    }

    private function batchOf($response): string
    {
        return $response->json('batch_id');
    }

    public function test_confirm_groups_each_possible_observation_with_its_single_candidate(): void
    {
        [$a, $b] = [$this->extra('b'), $this->extra('c')];
        $this->assertSame('possible', CatalogMatch::find($a->id)->confidence);

        $response = $this->bulk('confirm', [$a, $b])->assertOk();

        $this->assertSame(['applied', 'batch_id', 'skipped'], collect($response->json())->keys()->sort()->values()->all());
        $this->assertSame([2, []], [$response->json('applied'), $response->json('skipped')]);
        $this->assertTrue(Str::isUuid($response->json('batch_id')));
        $this->assertSame([$this->variantOf($this->anchor)], array_unique([$this->variantOf($a), $this->variantOf($b)]));
        $this->assertSame('high', CatalogMatch::find($a->id)->confidence);
        $decisions = CatalogDecision::orderBy('id')->get();
        $this->assertSame(['same', 'same'], $decisions->pluck('type')->all());
        $this->assertSame([$response->json('batch_id')], $decisions->pluck('target.batch_id')->unique()->values()->all());
    }

    public function test_every_action_writes_one_catalog_audit_row_per_decision_and_leaves_stores_untouched(): void
    {
        foreach (['confirm', 'ignore', 'keep_separate', 'new_product'] as $i => $action) {
            [$a, $b] = [$this->extra("x{$i}", ['name' => "Panadol Extra{$i} 500mg Tablets", 'selling_price' => 4321]), $this->extra("y{$i}", ['name' => "Panadol Extra{$i} 500mg Tablets", 'selling_price' => 4321])];
            $before = CatalogAuditLog::count();

            $batch = null;
            $this->assertStoreTablesUntouched(function () use ($action, $a, $b, &$batch) {
                $batch = $this->bulk($action, [$a, $b])->assertOk()->json('batch_id');
            });

            $this->assertSame(2, CatalogAuditLog::count() - $before, $action);
            $this->assertSame(2, CatalogAuditLog::where('batch_id', $batch)->count(), $action);
        }
        $rows = CatalogAuditLog::all();
        $this->assertSame([], $rows->filter(fn ($r) => str_contains($r->toJson(), 'Panadol') || collect($r->properties)->flatten()->contains(4321))->all());
        $this->assertSame(['CATALOG_IGNORE', 'CATALOG_NEW_PRODUCT', 'CATALOG_SAME'], $rows->pluck('action')->unique()->sort()->values()->all());
    }

    public function test_mixed_batch_reports_exact_skip_reasons(): void
    {
        $ok = $this->extra('b');
        $grouped = $this->observe('g');
        $this->matcher()->matchObservation($grouped);
        $conflict = $this->extra('c');
        CatalogMatch::find($conflict->id)->update(['confidence' => 'conflict']);
        $empty = $this->extra('d');
        CatalogMatch::find($empty->id)->update(['differences' => ['candidate_variant_ids' => []]]);
        $ambiguous = $this->extra('e');
        $second = $this->variant(CatalogVariant::find($this->variantOf($this->anchor))->family, ['pack_size' => '99']);
        CatalogMatch::find($ambiguous->id)->update(['differences' => ['candidate_variant_ids' => [$this->variantOf($this->anchor), $second->id]]]);

        $response = $this->bulk('confirm', [$ok, $grouped, $conflict, $empty, $ambiguous])->assertOk();

        $this->assertSame(1, $response->json('applied'));
        $reasons = collect($response->json('skipped'))->mapWithKeys(fn ($s) => [$s['store_product_id'] => $s['reason']])->all();
        $this->assertSame([
            $grouped->store_product_id => 'already_grouped',
            $conflict->store_product_id => 'not_possible',
            $empty->store_product_id => 'no_candidate',
            $ambiguous->store_product_id => 'ambiguous_candidates',
        ], $reasons);
        $this->assertSame(['store_id', 'store_product_id', 'reason'], array_keys($response->json('skipped.0')));
        $this->assertSame(1, CatalogDecision::count());
    }

    public function test_validation_cap_duplicates_and_unknown_items_are_rejected_without_writes(): void
    {
        $a = $this->extra('b');
        $removed = $this->extra('r');
        $removed->update(['removed_at' => now()]);
        $over = array_map(fn () => ['store_id' => (string) Str::uuid(), 'store_product_id' => (string) Str::uuid()], range(1, 51));

        $this->postJson(self::URL, ['action' => 'confirm', 'items' => $over])->assertStatus(422);
        $this->postJson(self::URL, ['action' => 'confirm', 'items' => []])->assertStatus(422);
        $this->postJson(self::URL, ['action' => 'all', 'items' => [$this->key($a)]])->assertStatus(422);
        $this->postJson(self::URL, ['action' => 'ignore', 'items' => [$this->key($a)], 'variant_id' => (string) Str::uuid()])->assertStatus(422);
        $this->postJson(self::URL, ['action' => 'ignore', 'items' => [['store_id' => 'x', 'store_product_id' => 'y']]])->assertStatus(422);
        $this->assertSame('duplicate_items', $this->bulk('ignore', [$a, $a])->assertStatus(422)->json('code'));
        $this->assertSame('unknown_observation', $this->bulk('ignore', [$a, $removed])->assertStatus(422)->json('code'));
        $this->assertSame('unknown_observation', $this->postJson(self::URL, ['action' => 'ignore', 'items' => [['store_id' => (string) Str::uuid(), 'store_product_id' => (string) Str::uuid()]]])->json('code'));
        $this->assertSame('unknown_variant', $this->bulk('confirm', [$a], ['variant_id' => (string) Str::uuid()])->assertStatus(422)->json('code'));
        $this->assertSame(0, CatalogDecision::count());
    }

    public function test_an_already_ignored_observation_is_skipped(): void
    {
        $a = $this->extra('b');
        $this->decisions()->ignore($this->key($a), $this->admin());

        $response = $this->bulk('ignore', [$a])->assertOk();

        $this->assertSame([null, 0, 'already_ignored'], [$response->json('batch_id'), $response->json('applied'), $response->json('skipped.0.reason')]);
        $this->assertSame(1, CatalogDecision::count());
    }

    public function test_keep_actions_skip_rows_already_kept_separate_by_a_different_decision(): void
    {
        $a = $this->extra('b');
        $this->decisions()->different($this->key($a), ['variant_id' => $this->variantOf($this->anchor)], $this->admin());
        CatalogMatch::find($a->id)->update(['confidence' => 'none', 'variant_id' => null, 'differences' => ['decision' => 'different', 'candidate_variant_ids' => [$this->variantOf($this->anchor)]]]);

        foreach (['keep_separate', 'new_product'] as $action) {
            $response = $this->bulk($action, [$a])->assertOk();
            $this->assertSame([0, 'already_separate'], [$response->json('applied'), $response->json('skipped.0.reason')]);
        }
        $this->assertSame(1, CatalogDecision::count());
    }

    public function test_bulk_audit_rows_carry_the_batch_id_and_single_ones_do_not(): void
    {
        $single = $this->decisions()->ignore($this->key($this->extra('s')), $this->admin());
        $batch = $this->bulk('ignore', [$this->extra('b')])->json('batch_id');
        $this->deleteJson(self::BATCH_URL.$batch)->assertOk();

        $rows = CatalogAuditLog::all();

        $this->assertEqualsCanonicalizing([
            ['CATALOG_IGNORE', $single->id, null],
            ['CATALOG_IGNORE', $rows->firstWhere('action', 'CATALOG_REVERT')->subject_id, $batch],
            ['CATALOG_REVERT', $rows->firstWhere('action', 'CATALOG_REVERT')->subject_id, $batch],
        ], $rows->map(fn ($r) => [$r->action, $r->subject_id, $r->batch_id])->all());
        $this->assertSame([['type']], $rows->map(fn ($r) => array_keys($r->properties))->unique()->values()->all());
    }

    public function test_keep_separate_accepts_a_conflict_row(): void
    {
        $a = $this->extra('b');
        CatalogMatch::find($a->id)->update(['confidence' => 'conflict']);

        $this->bulk('keep_separate', [$a])->assertOk()->assertJsonPath('applied', 1);

        $this->assertNotSame($this->variantOf($this->anchor), $this->variantOf($a));
    }

    public function test_fifty_items_are_accepted(): void
    {
        $items = array_map(fn ($i) => $this->extra("s{$i}"), range(1, 50));

        $this->assertSame(50, $this->bulk('ignore', $items)->assertOk()->json('applied'));
    }

    public function test_confirm_can_override_the_variant_for_all_items(): void
    {
        $a = $this->extra('b');
        $other = $this->variant($this->family(['brand' => 'Imported']));

        $this->bulk('confirm', [$a], ['variant_id' => $other->id])->assertOk();

        $this->assertSame($other->id, $this->variantOf($a));
    }

    public function test_ignore_excludes_the_observations(): void
    {
        $a = $this->extra('b');

        $this->bulk('ignore', [$a])->assertOk()->assertJsonPath('applied', 1);

        $this->assertSame([null, 'none', ['decision' => 'ignore']], array_values(CatalogMatch::find($a->id)->only(['variant_id', 'confidence', 'differences'])));
        $this->assertSame('ignore', CatalogDecision::sole()->type);
    }

    public function test_keep_separate_and_new_product_make_the_observation_its_own_product_that_survives_rebuilds(): void
    {
        foreach (['keep_separate', 'new_product'] as $action) {
            $name = $action === 'keep_separate' ? 'Panadol Extra 500mg Tablets' : 'Panadol Max 500mg Tablets';
            $a = $this->extra("a-{$action}", ['name' => $name]);
            $late = $this->extra("late-{$action}", ['name' => $name]);

            $this->bulk($action, [$a])->assertOk()->assertJsonPath('applied', 1);

            $own = CatalogVariant::find($this->variantOf($a));
            $this->assertNotSame($this->variantOf($this->anchor), $own->id);
            $this->assertNotSame(CatalogVariant::find($this->variantOf($this->anchor))->catalog_product_id, $own->catalog_product_id);
            $this->assertSame('high', CatalogMatch::find($a->id)->confidence);
            for ($i = 0; $i < 3; $i++) {
                $this->matcher()->rebuild();
                $this->assertSame($own->id, $this->variantOf($a), "rebuild {$i}");
                $this->assertSame('active', $own->fresh()->status);
            }
            $this->assertSame($own->id, $this->variantOf($late));
        }
    }

    public function test_batch_undo_restores_the_exact_prior_state_and_removes_created_entries(): void
    {
        [$a, $b, $c] = [$this->extra('b'), $this->extra('c', ['name' => 'Panadol Max 500mg Tablets']), $this->extra('d', ['name' => 'Panadol Plus 500mg Tablets'])];
        $before = $this->snapshot();
        $beforeDecisions = CatalogDecision::count();

        $batch = $this->batchOf($this->bulk('keep_separate', [$a, $b])->assertOk());
        $ignoreBatch = $this->batchOf($this->bulk('ignore', [$c])->assertOk());
        $this->assertNotSame($before, $this->snapshot());

        $this->assertStoreTablesUntouched(function () use ($batch, $ignoreBatch) {
            $response = $this->deleteJson(self::BATCH_URL.$batch)->assertOk();
            $this->assertSame(['already_reverted', 'batch_id', 'reverted'], collect($response->json())->keys()->sort()->values()->all());
            $this->assertSame([$batch, 2, 0], [$response->json('batch_id'), $response->json('reverted'), $response->json('already_reverted')]);
            $this->deleteJson(self::BATCH_URL.$ignoreBatch)->assertOk();
        });

        $this->assertSame($before, $this->snapshot());
        $this->assertSame($beforeDecisions + 3, CatalogDecision::count());
        $this->assertSame(0, CatalogDecision::whereNull('reverted_at')->count());
        $this->assertSame(0, \App\Models\Catalog\CatalogFieldValue::where('source_ref', 'Store scan')->whereNotIn('owner_id', array_merge(\App\Models\Catalog\CatalogProduct::pluck('id')->all(), CatalogVariant::pluck('id')->all()))->count());
    }

    public function test_second_batch_revert_is_rejected_and_unknown_batch_is_404(): void
    {
        $batch = $this->batchOf($this->bulk('ignore', [$this->extra('b')])->assertOk());
        $this->deleteJson(self::BATCH_URL.$batch)->assertOk();

        $response = $this->deleteJson(self::BATCH_URL.$batch)->assertStatus(422);

        $this->assertSame(['message' => 'This batch has already been reverted.', 'code' => 'batch_already_reverted'], $response->json());
        $this->deleteJson(self::BATCH_URL.Str::uuid())->assertNotFound();
        $this->deleteJson(self::BATCH_URL.'not-a-uuid')->assertNotFound();
    }

    public function test_partially_reverted_batch_reverts_the_rest_and_reports_both_counts(): void
    {
        [$a, $b] = [$this->extra('b'), $this->extra('c', ['name' => 'Panadol Max 500mg Tablets'])];
        $before = $this->snapshot();
        $batch = $this->batchOf($this->bulk('keep_separate', [$a, $b])->assertOk());
        $first = CatalogDecision::where('target->observation->store_product_id', $a->store_product_id)->sole();

        $this->deleteJson('/api/v1/admin/catalog/decisions/'.$first->id)->assertOk();
        $response = $this->deleteJson(self::BATCH_URL.$batch)->assertOk();

        $this->assertSame([1, 1], [$response->json('reverted'), $response->json('already_reverted')]);
        $this->assertSame($before, $this->snapshot());
    }

    public function test_a_failure_part_way_leaves_no_partial_batch(): void
    {
        [$a, $b] = [$this->extra('b'), $this->extra('c')];
        $before = [$this->snapshot(), CatalogDecision::count(), CatalogAuditLog::count()];
        CatalogAuditLog::creating(function () {
            static $calls = 0;
            if (++$calls === 2) {
                throw new \RuntimeException('boom');
            }
        });

        $this->bulk('confirm', [$a, $b])->assertStatus(500);

        $this->assertSame($before, [$this->snapshot(), CatalogDecision::count(), CatalogAuditLog::count()]);
    }

    public function test_responses_never_carry_prices_or_store_names(): void
    {
        $a = $this->extra('b', ['selling_price' => 98765]);

        $json = $this->bulk('confirm', [$a, $this->anchor])->assertOk()->getContent();

        $this->assertStringNotContainsString('98765', $json);
        $this->assertStringNotContainsString('price', strtolower($json));
        $this->assertStringNotContainsString('store_name', $json);
    }
}
