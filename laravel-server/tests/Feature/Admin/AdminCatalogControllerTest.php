<?php

namespace Tests\Feature\Admin;

use App\Models\Catalog\CatalogAuditLog;
use App\Models\Catalog\CatalogDecision;
use App\Models\Catalog\CatalogObservation;
use App\Models\Catalog\CatalogRun;
use App\Models\Product;
use App\Models\Store;
use App\Models\User;
use App\Services\Catalog\CatalogObservationRefresher;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Route;
use Laravel\Sanctum\Sanctum;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Concerns\BuildsCatalogEntries;
use Tests\Concerns\MakesCatalogDecisions;
use Tests\TestCase;

class AdminCatalogControllerTest extends TestCase
{
    use BuildsCatalogEntries;
    use MakesCatalogDecisions;
    use RefreshDatabase;

    private const BASE = '/api/v1/admin/catalog';

    private function as(string $role): User
    {
        $user = User::create(['first_name' => 'U', 'last_name' => $role, 'email' => "{$role}@dumosrx.com", 'password' => bcrypt('x'), 'role' => $role]);
        Sanctum::actingAs($user);

        return $user;
    }

    /** @return array{pack12: CatalogObservation, pack24: CatalogObservation, family: string, variant12: string, variant24: string, other: string} */
    private function world(): array
    {
        $owner = User::create(['first_name' => 'O', 'last_name' => 'A', 'email' => 'o@dumosrx.com', 'password' => bcrypt('x'), 'role' => 'store_owner']);
        $store = Store::create(['user_id' => $owner->id, 'name' => 'a', 'store_slug' => 'a', 'device_id' => 'WEB-a']);
        foreach (['12', '24'] as $pack) {
            Product::create(['user_id' => $owner->id, 'store_id' => $store->id, 'name' => 'Panadol 500mg Tablets', 'generic_name' => 'Paracetamol', 'strength' => '500mg', 'dosage_form' => 'Tablet', 'pack_size' => $pack, 'selling_price' => 4321, 'default_cost_price' => 7777]);
        }
        app(CatalogObservationRefresher::class)->refresh();
        [$pack12, $pack24] = [CatalogObservation::where('pack_size', '12')->sole(), CatalogObservation::where('pack_size', '24')->sole()];
        $variant12 = $this->variantOf($pack12);
        $variant24 = $this->variantOf($pack24);

        return [
            'pack12' => $pack12, 'pack24' => $pack24, 'variant12' => $variant12, 'variant24' => $variant24,
            'family' => \App\Models\Catalog\CatalogVariant::find($variant12)->catalog_product_id,
            'other' => $this->family(['brand' => 'Imported'])->id,
        ];
    }

    public static function routes(): array
    {
        return [
            'list' => ['getJson', ''],
            'missing' => ['getJson', '/missing-counts'],
            'detail' => ['getJson', '/families/{family}'],
            'possible' => ['getJson', '/possible-matches'],
            'patch family' => ['patchJson', '/families/{family}', ['field' => 'brand', 'value' => 'X']],
            'patch variant' => ['patchJson', '/variants/{variant12}', ['field' => 'barcode', 'value' => '6150123456780']],
            'archive family' => ['postJson', '/families/{other}/archive'],
            'archive variant' => ['postJson', '/variants/{variant24}/archive'],
            'merge families' => ['postJson', '/families/merge', ['absorbed_id' => '{other}', 'survivor_id' => '{family}']],
            'merge variants' => ['postJson', '/variants/merge', ['absorbed_id' => '{variant24}', 'survivor_id' => '{variant12}']],
            'decision' => ['postJson', '/decisions', ['type' => 'ignore', 'observation' => ['store_id' => '{store}', 'store_product_id' => '{product}']]],
            'recent decisions' => ['getJson', '/decisions/recent'],
            'revert' => ['deleteJson', '/decisions/{decision}'],
            'bulk decision' => ['postJson', '/decisions/bulk', ['action' => 'ignore', 'items' => [['store_id' => '{store}', 'store_product_id' => '{product}']]]],
            'revert batch' => ['deleteJson', '/decisions/batches/{batch}'],
            'data' => ['getJson', '/data'],
            'start run' => ['postJson', '/runs', ['action' => 'import_nafdac']],
            'step run' => ['postJson', '/runs/{run}/step'],
            'export' => ['postJson', '/export', ['format' => 'json']],
        ];
    }

    private function fill(mixed $value, array $ids): mixed
    {
        if (is_array($value)) {
            return array_map(fn ($v) => $this->fill($v, $ids), $value);
        }

        return is_string($value) ? preg_replace_callback('/\{(\w+)\}/', fn ($m) => $ids[$m[1]], $value) : $value;
    }

    private function ids(array $w): array
    {
        $decision = $this->decisions()->ignore($this->key($w['pack24']), $this->admin());
        $batch = (string) \Illuminate\Support\Str::uuid();
        $decision->update(['target' => [...$decision->target, 'batch_id' => $batch]]);

        $run = CatalogRun::create(['action' => 'rebuild', 'status' => 'succeeded', 'requested_by' => $this->admin(), 'started_at' => now()]);

        return $w + ['store' => $w['pack12']->store_id, 'product' => $w['pack12']->store_product_id, 'decision' => $decision->id, 'batch' => $batch, 'run' => $run->id];
    }

    #[DataProvider('routes')]
    public function test_non_super_admins_and_guests_are_refused(string $method, string $path, array $body = []): void
    {
        $ids = $this->ids($this->world());
        $url = self::BASE.$this->fill($path, $ids);
        $body = $this->fill($body, $ids);

        $this->{$method}($url, $body)->assertStatus(401);
        foreach (['agent', 'store_owner'] as $role) {
            $this->as($role);
            $this->{$method}($url, $body)->assertStatus(403);
        }
        $this->assertSame(1, CatalogDecision::count());
    }

    #[DataProvider('routes')]
    public function test_super_admin_is_served(string $method, string $path, array $body = []): void
    {
        $ids = $this->ids($this->world());
        $this->as('super_admin');

        $response = $this->{$method}(self::BASE.$this->fill($path, $ids), $this->fill($body, $ids));

        $this->assertContains($response->getStatusCode(), [200, 201], $response->getContent());
    }

    public function test_every_catalog_route_requires_super_admin(): void
    {
        $routes = collect(Route::getRoutes()->getRoutes())->filter(fn ($r) => str_starts_with($r->uri(), 'api/v1/admin/catalog'));

        $this->assertCount(count(self::routes()), $routes);
        foreach ($routes as $route) {
            $this->assertContains('role:super_admin', $route->gatherMiddleware(), $route->uri());
            $this->assertContains('can:manage,App\\Models\\Catalog\\CatalogProduct', $route->gatherMiddleware(), $route->uri());
        }
    }

    public function test_list_defaults_to_fifty_per_page_and_rejects_unlisted_sizes(): void
    {
        foreach (range(1, 51) as $i) {
            $this->family(['brand' => sprintf('Brand %02d', $i), 'generic_name' => "G{$i}"]);
        }
        $this->as('super_admin');

        $first = $this->getJson(self::BASE)->assertOk();
        $this->assertCount(50, $first->json('data'));
        $this->assertSame(51, $first->json('total'));
        $this->assertCount(1, $this->getJson(self::BASE.'?page=2')->json('data'));
        $this->assertCount(10, $this->getJson(self::BASE.'?per_page=10')->json('data'));
        $this->getJson(self::BASE.'?per_page=500')->assertStatus(422)->assertJsonValidationErrors('per_page');
        $this->getJson(self::BASE.'/possible-matches?per_page=5')->assertStatus(422);
        $this->getJson(self::BASE.'?status=bogus')->assertStatus(422);
    }

    public function test_detail_of_an_unknown_family_is_not_found(): void
    {
        $this->as('super_admin');

        $this->getJson(self::BASE.'/families/'.fake()->uuid())->assertNotFound()->assertJsonPath('message', 'Catalog entry not found.');
    }

    public function test_decision_validation_rejects_bad_types_and_missing_keys(): void
    {
        $w = $this->world();
        $this->as('super_admin');
        $obs = ['store_id' => $w['pack12']->store_id, 'store_product_id' => $w['pack12']->store_product_id];

        foreach ([
            [['type' => 'bogus'], 'type'],
            [[], 'type'],
            [['type' => 'same', 'observation' => $obs], 'variant_id'],
            [['type' => 'same', 'variant_id' => $w['variant12'], 'observation' => ['store_id' => 'x']], 'observation.store_product_id'],
            [['type' => 'ignore'], 'observation'],
            [['type' => 'different', 'a' => ['observation' => $obs], 'b' => []], 'b.variant_id'],
            [['type' => 'different', 'a' => [], 'b' => ['variant_id' => $w['variant24']]], 'a.observation'],
        ] as [$payload, $errorKey]) {
            $this->postJson(self::BASE.'/decisions', $payload)->assertStatus(422)->assertJsonValidationErrors($errorKey);
        }
        $this->assertSame(0, CatalogDecision::count());
    }

    public function test_override_fields_must_match_the_route(): void
    {
        $w = $this->world();
        $this->as('super_admin');

        $this->patchJson(self::BASE."/variants/{$w['variant12']}", ['field' => 'brand', 'value' => 'X'])->assertStatus(422)->assertJsonValidationErrors('field');
        $this->patchJson(self::BASE."/families/{$w['family']}", ['field' => 'barcode', 'value' => '1'])->assertStatus(422)->assertJsonValidationErrors('field');
        $this->patchJson(self::BASE."/families/{$w['family']}", ['field' => 'brand'])->assertStatus(422)->assertJsonValidationErrors('value');
        $this->assertSame(0, CatalogDecision::count());
    }

    public function test_override_values_are_capped_at_the_column_width_with_a_422(): void
    {
        $w = $this->world();
        $this->as('super_admin');

        $this->patchJson(self::BASE."/variants/{$w['variant12']}", ['field' => 'pack_size', 'value' => str_repeat('p', 200)])->assertOk();
        $this->assertSame(str_repeat('p', 200), \App\Models\Catalog\CatalogVariant::find($w['variant12'])->pack_size);
        $this->patchJson(self::BASE."/variants/{$w['variant12']}", ['field' => 'pack_size', 'value' => str_repeat('p', 256)])->assertStatus(422)->assertJsonValidationErrors('value');
        $this->patchJson(self::BASE."/variants/{$w['variant12']}", ['field' => 'barcode', 'value' => str_repeat('9', 256)])->assertStatus(422)->assertJsonValidationErrors('value');
        $this->patchJson(self::BASE."/families/{$w['family']}", ['field' => 'category', 'value' => str_repeat('c', 101)])->assertStatus(422)->assertJsonValidationErrors('value');
        $this->patchJson(self::BASE."/families/{$w['family']}", ['field' => 'dosage_form', 'value' => str_repeat('f', 255)])->assertOk();
    }

    public function test_non_uuid_ids_are_refused_before_reaching_the_service(): void
    {
        $w = $this->world();
        $this->as('super_admin');
        $obs = ['store_id' => $w['pack12']->store_id, 'store_product_id' => $w['pack12']->store_product_id];

        foreach (['/families/nope', '/families/nope/archive', '/variants/nope/archive'] as $path) {
            $this->getJson(self::BASE.$path)->assertNotFound();
        }
        $this->patchJson(self::BASE.'/families/nope', ['field' => 'brand', 'value' => 'X'])->assertNotFound();
        $this->deleteJson(self::BASE.'/decisions/nope')->assertNotFound();
        $this->postJson(self::BASE.'/families/merge', ['absorbed_id' => 'nope', 'survivor_id' => $w['family']])->assertStatus(422)->assertJsonValidationErrors('absorbed_id');
        $this->postJson(self::BASE.'/variants/merge', ['absorbed_id' => $w['variant12'], 'survivor_id' => 'nope'])->assertStatus(422)->assertJsonValidationErrors('survivor_id');
        $this->postJson(self::BASE.'/decisions', ['type' => 'same', 'observation' => $obs, 'variant_id' => 'nope'])->assertStatus(422)->assertJsonValidationErrors('variant_id');
        $this->postJson(self::BASE.'/decisions', ['type' => 'ignore', 'observation' => ['store_id' => 'x', 'store_product_id' => $obs['store_product_id']]])->assertStatus(422)->assertJsonValidationErrors('observation.store_id');
    }

    public function test_service_rejections_map_to_422_with_message_and_write_nothing(): void
    {
        $w = $this->world();
        $this->as('super_admin');
        $logs = CatalogAuditLog::count();

        $this->postJson(self::BASE.'/families/merge', ['absorbed_id' => $w['family'], 'survivor_id' => $w['family']])
            ->assertStatus(422)->assertJsonPath('message', 'An entry cannot be merged into itself.');
        $this->postJson(self::BASE.'/variants/merge', ['absorbed_id' => $w['variant12'], 'survivor_id' => $this->variant($this->family(['brand' => 'Z']))->id])
            ->assertStatus(422)->assertJsonPath('message', 'Only variants of the same family can be merged.');
        $this->patchJson(self::BASE.'/families/'.fake()->uuid(), ['field' => 'brand', 'value' => 'X'])->assertStatus(422);
        $this->deleteJson(self::BASE.'/decisions/'.fake()->uuid())->assertStatus(422)->assertJsonPath('message', 'Decision not found or already reverted.');

        $first = $this->postJson(self::BASE.'/families/merge', ['absorbed_id' => $w['other'], 'survivor_id' => $w['family']])->assertCreated();
        $this->postJson(self::BASE.'/families/'.$w['family'].'/archive')->assertCreated();
        $logsAfter = CatalogAuditLog::count();
        $decisions = CatalogDecision::count();
        $this->deleteJson(self::BASE.'/decisions/'.$first->json('id'))->assertOk();
        $this->deleteJson(self::BASE.'/decisions/'.$first->json('id'))->assertStatus(422);

        $this->assertSame($logs + 2, $logsAfter);
        $this->assertSame($decisions, CatalogDecision::count());
        $this->assertSame($logsAfter + 1, CatalogAuditLog::count());
    }

    public function test_full_flow_list_detail_same_decision_and_revert(): void
    {
        $w = $this->world();
        $admin = $this->as('super_admin');

        $list = $this->getJson(self::BASE)->assertOk();
        $this->assertContains($w['family'], collect($list->json('data'))->pluck('id')->all());

        $detail = $this->getJson(self::BASE."/families/{$w['family']}")->assertOk();
        $this->assertSame($w['family'], $detail->json('id'));
        $this->assertEqualsCanonicalizing([$w['variant12'], $w['variant24']], collect($detail->json('variants'))->pluck('id')->all());

        $decision = $this->postJson(self::BASE.'/decisions', ['type' => 'same', 'observation' => $this->key($w['pack12']), 'variant_id' => $w['variant24']])
            ->assertCreated()->assertJsonPath('type', 'same')->assertJsonPath('actor_id', $admin->id);
        $this->assertSame($w['variant24'], $this->variantOf($w['pack12']));

        $this->deleteJson(self::BASE.'/decisions/'.$decision->json('id'))->assertOk();
        $this->assertSame($w['variant12'], $this->variantOf($w['pack12']));
        $this->assertNotNull(CatalogDecision::find($decision->json('id'))->reverted_at);
    }

    public function test_archive_merge_override_decisions_and_revert_leave_store_tables_untouched(): void
    {
        $w = $this->world();
        $this->as('super_admin');

        $this->assertStoreTablesUntouched(function () use ($w) {
            $this->patchJson(self::BASE."/variants/{$w['variant12']}", ['field' => 'barcode', 'value' => '6150123456780'])->assertOk();
            $this->postJson(self::BASE."/variants/{$w['variant24']}/archive")->assertCreated();
            $merge = $this->postJson(self::BASE.'/families/merge', ['absorbed_id' => $w['other'], 'survivor_id' => $w['family']])->assertCreated();
            $this->deleteJson(self::BASE.'/decisions/'.$merge->json('id'))->assertOk();
            $this->postJson(self::BASE.'/decisions', ['type' => 'ignore', 'observation' => $this->key($w['pack12'])])->assertCreated();
        });
    }

    public function test_a_variant_merge_can_be_undone_from_the_detail_merged_variants(): void
    {
        $w = $this->world();
        $this->as('super_admin');
        $merge = $this->postJson(self::BASE.'/variants/merge', ['absorbed_id' => $w['variant24'], 'survivor_id' => $w['variant12']])->assertCreated();

        $detail = $this->getJson(self::BASE."/families/{$w['family']}")->assertOk();
        $this->assertSame([$w['variant12']], collect($detail->json('variants'))->pluck('id')->all());
        $this->assertSame([['id' => $w['variant24'], 'pack_size' => '24', 'merged_into_id' => $w['variant12'], 'merge_decision_id' => $merge->json('id')]], $detail->json('merged_variants'));

        $this->deleteJson(self::BASE.'/decisions/'.$detail->json('merged_variants.0.merge_decision_id'))->assertOk();

        $after = $this->getJson(self::BASE."/families/{$w['family']}")->assertOk();
        $this->assertSame([], $after->json('merged_variants'));
        $this->assertEqualsCanonicalizing([$w['variant12'], $w['variant24']], collect($after->json('variants'))->pluck('id')->all());
    }

    public function test_responses_never_expose_cost_stock_or_supplier(): void
    {
        $w = $this->world();
        $this->as('super_admin');
        $this->decisions()->ignore($this->key($w['pack24']), $this->admin());

        foreach (['', '/missing-counts', '/possible-matches', "/families/{$w['family']}", '/data'] as $path) {
            $keys = $this->keysOf($this->getJson(self::BASE.$path)->assertOk()->json());
            foreach ($keys as $key) {
                $this->assertDoesNotMatchRegularExpression('/cost|stock|quantity|supplier/i', (string) $key, $path);
            }
            $this->assertStringNotContainsString('7777', $this->getJson(self::BASE.$path)->getContent(), $path);
        }
    }

    private function keysOf(mixed $data): array
    {
        $keys = [];
        foreach ((array) $data as $key => $value) {
            $keys[] = $key;
            if (is_array($value)) {
                $keys = array_merge($keys, $this->keysOf($value));
            }
        }

        return $keys;
    }

    public function test_the_legacy_products_endpoint_is_gone(): void
    {
        $this->as('super_admin');

        $this->getJson('/api/v1/admin/products')->assertNotFound();
    }
}
