<?php

namespace Tests\Feature\Catalog;

use App\Models\Catalog\CatalogDecision;
use App\Models\Catalog\CatalogObservation;
use App\Models\Store;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Laravel\Sanctum\Sanctum;
use Tests\Concerns\BuildsCatalogEntries;
use Tests\Concerns\MakesCatalogDecisions;
use Tests\TestCase;

class CatalogRecentDecisionsTest extends TestCase
{
    use BuildsCatalogEntries;
    use MakesCatalogDecisions;
    use RefreshDatabase;

    private const URL = '/api/v1/admin/catalog/decisions/recent';

    protected function setUp(): void
    {
        parent::setUp();
        Sanctum::actingAs(User::find($this->admin()));
        $this->matcher()->matchObservation($this->observe('anchor'));
    }

    private function storeNamed(string $name): string
    {
        $owner = User::create(['first_name' => 'O', 'last_name' => $name, 'email' => "{$name}@dumosrx.com", 'password' => bcrypt('x'), 'role' => 'store_owner']);
        $store = Store::create(['user_id' => $owner->id, 'name' => $name, 'store_slug' => strtolower($name), 'device_id' => 'WEB-'.$name]);

        return $this->storeIds[$name] = $store->id;
    }

    private function item(string $store): CatalogObservation
    {
        $this->storeNamed($store);
        $observation = $this->observe($store, ['name' => 'Panadol Extra Tablets', 'selling_price' => 4321]);
        $this->matcher()->matchObservation($observation);

        return $observation;
    }

    private function bulk(string $action, array $observations)
    {
        return $this->postJson('/api/v1/admin/catalog/decisions/bulk', ['action' => $action, 'items' => array_map(fn ($o) => $this->key($o), $observations)])->assertOk();
    }

    private function recent(string $query = '')
    {
        return $this->getJson(self::URL.$query)->assertOk();
    }

    public function test_a_bulk_batch_is_one_entry_with_three_labels_and_a_remainder(): void
    {
        $items = array_map(fn ($n) => $this->item("Store {$n}"), ['a', 'b', 'c', 'd']);
        $batch = $this->bulk('ignore', $items)->json('batch_id');

        $data = $this->recent()->json('data');

        $this->assertCount(1, $data);
        $this->assertSame(['batch', $batch, 'ignore', 4, 'active', true, 'Ada Admin'], [$data[0]['kind'], $data[0]['batch_id'], $data[0]['action'], $data[0]['count'], $data[0]['status'], $data[0]['can_undo'], $data[0]['actor_name']]);
        $this->assertSame($batch, $data[0]['key']);
        $this->assertCount(4, $data[0]['decision_ids']);
        $this->assertSame(1, $data[0]['summary']['more']);
        $this->assertSame(['Panadol Extra Tablets (Store a)', 'Panadol Extra Tablets (Store b)', 'Panadol Extra Tablets (Store c)'], collect($data[0]['summary']['items'])->pluck('label')->sort()->values()->all());
    }

    public function test_bulk_actions_map_to_plain_action_names(): void
    {
        $this->bulk('ignore', [$this->item('Stwo')]);
        $this->bulk('keep_separate', [$this->item('Sone')]);

        $this->assertEqualsCanonicalizing(['keep_separate', 'ignore'], collect($this->recent()->json('data'))->pluck('action')->all());
    }

    public function test_single_decisions_are_listed_by_type_with_labels(): void
    {
        $variant = $this->variant($family = $this->family(['brand' => 'Panadol']), ['pack_size' => '12']);
        $other = $this->family(['brand' => 'Imported', 'generic_name' => 'Zinc']);
        $archived = $this->family(['brand' => 'Retired', 'generic_name' => 'Iron']);
        $this->decisions()->ignore($this->key($this->item('Sign')), $this->admin());
        $this->decisions()->override('family', $family->id, 'category', str_repeat('x', 60), $this->admin());
        $this->decisions()->override('variant', $variant->id, 'barcode', '6150123456780', $this->admin());
        $this->decisions()->archive('family', $archived->id, $this->admin());
        $this->decisions()->mergeFamilies($other->id, $family->id, $this->admin());

        $entries = collect($this->recent()->json('data'))->groupBy('action')->map->first();

        $labels = collect($this->recent()->json('data'))->pluck('summary.items.0.label');
        $this->assertSame('Panadol Extra Tablets (Sign)', $entries['ignore']['summary']['items'][0]['label']);
        $this->assertContains('category set to "'.str_repeat('x', 40).'..." on Panadol', $labels);
        $this->assertContains('barcode set to "6150123456780" on Panadol 12', $labels);
        $this->assertSame('Retired', $entries['archive']['summary']['items'][0]['label']);
        $this->assertSame('Imported into Panadol', $entries['merge']['summary']['items'][0]['label']);
        $this->assertSame(['single', null, 1, 0], [$entries['merge']['kind'], $entries['merge']['batch_id'], $entries['merge']['count'], $entries['merge']['summary']['more']]);
    }

    public function test_status_follows_the_reverts(): void
    {
        $batch = $this->bulk('ignore', [$this->item('Sa'), $this->item('Sb')])->json('batch_id');
        $single = $this->decisions()->ignore($this->key($this->item('Sc')), $this->admin());
        $partial = $this->bulk('ignore', [$this->item('Sd'), $this->item('Se')])->json('batch_id');
        $this->deleteJson("/api/v1/admin/catalog/decisions/batches/{$batch}")->assertOk();
        $this->deleteJson("/api/v1/admin/catalog/decisions/{$single->id}")->assertOk();
        CatalogDecision::where('target->batch_id', $partial)->orderBy('id')->first()->update(['reverted_at' => now()]);

        $entries = collect($this->recent()->json('data'))->keyBy(fn ($e) => $e['batch_id'] ?? $e['decision_ids'][0]);

        $this->assertSame(['reverted', false], [$entries[$batch]['status'], $entries[$batch]['can_undo']]);
        $this->assertSame(['reverted', false], [$entries[$single->id]['status'], $entries[$single->id]['can_undo']]);
        $this->assertSame(['partly_reverted', true], [$entries[$partial]['status'], $entries[$partial]['can_undo']]);
        $this->assertNotNull($entries[$batch]['reverted_at']);
    }

    public function test_active_entries_have_no_reverted_at(): void
    {
        $this->bulk('ignore', [$this->item('S0')]);

        $this->assertNull($this->recent()->json('data.0.reverted_at'));
    }

    public function test_entry_and_item_expose_only_the_pinned_keys_and_no_prices(): void
    {
        $this->bulk('ignore', [$this->item('S0')]);

        $response = $this->recent();
        $entry = $response->json('data.0');

        $keys = ['key', 'kind', 'batch_id', 'decision_ids', 'action', 'count', 'created_at', 'actor_name', 'status', 'reverted_at', 'can_undo', 'summary'];
        $this->assertEqualsCanonicalizing($keys, array_keys($entry));
        $this->assertSame(['items', 'more'], array_keys($entry['summary']));
        $this->assertSame(['label'], array_keys($entry['summary']['items'][0]));
        $this->assertSame(['page', 'per_page', 'total', 'last_page'], array_keys($response->json('meta')));
        $this->assertStringNotContainsString('4321', $response->getContent());
        $this->assertStringNotContainsString('price', strtolower($response->getContent()));
        $this->assertStringNotContainsString('@', $response->getContent());
    }

    public function test_newest_first_with_a_deterministic_tie_break(): void
    {
        $old = $this->decide('ignore', ['observation' => ['store_id' => 's', 'store_product_id' => 'p']], '2026-01-01 10:00:00');
        $tieA = $this->decide('ignore', ['observation' => ['store_id' => 's', 'store_product_id' => 'q']], '2026-01-02 10:00:00');
        $tieB = $this->decide('ignore', ['observation' => ['store_id' => 's', 'store_product_id' => 'r']], '2026-01-02 10:00:00');
        $new = $this->decide('ignore', ['observation' => ['store_id' => 's', 'store_product_id' => 't']], '2026-01-03 10:00:00');

        $ids = collect($this->recent()->json('data'))->pluck('decision_ids.0')->all();

        $ties = collect([$tieA->id, $tieB->id])->sortDesc()->values()->all();
        $this->assertSame([$new->id, ...$ties, $old->id], $ids);
    }

    public function test_pagination_and_per_page_validation(): void
    {
        foreach (range(1, 12) as $i) {
            $this->decide('ignore', ['observation' => ['store_id' => 's', 'store_product_id' => "p{$i}"]], sprintf('2026-01-%02d 10:00:00', $i));
        }

        $first = $this->recent('?per_page=10');
        $second = $this->recent('?per_page=10&page=2');
        $beyond = $this->recent('?per_page=10&page=3');

        $this->assertSame(['page' => 1, 'per_page' => 10, 'total' => 12, 'last_page' => 2], $first->json('meta'));
        $this->assertCount(10, $first->json('data'));
        $this->assertCount(2, $second->json('data'));
        $this->assertSame([], $beyond->json('data'));
        $this->assertSame(25, $this->recent()->json('meta.per_page'));
        foreach (['?per_page=100', '?per_page=abc', '?page=0', '?page=x'] as $bad) {
            $this->getJson(self::URL.$bad)->assertStatus(422);
        }
    }

    public function test_the_query_count_does_not_grow_with_the_number_of_entries(): void
    {
        $family = $this->family(['brand' => 'Panadol']);
        $serial = 0;
        $count = function (int $entries) use ($family, &$serial) {
            for ($i = 0; $i < $entries; $i++) {
                $this->decisions()->ignore($this->key($this->item('Q'.++$serial)), $this->admin());
                $this->decisions()->override('family', $family->id, 'category', "c{$i}", $this->admin());
            }
            DB::flushQueryLog();
            DB::enableQueryLog();
            $this->recent('?per_page=50');

            return count(DB::getQueryLog());
        };

        $this->assertSame($count(1), $count(12));
    }

    public function test_listing_is_read_only(): void
    {
        $this->bulk('ignore', [$this->item('S0')]);
        $decisions = CatalogDecision::orderBy('id')->get()->toArray();

        $this->assertStoreTablesUntouched(fn () => $this->recent());

        $this->assertSame($decisions, CatalogDecision::orderBy('id')->get()->toArray());
    }
}
