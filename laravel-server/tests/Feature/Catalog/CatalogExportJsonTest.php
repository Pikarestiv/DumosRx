<?php

namespace Tests\Feature\Catalog;

use App\Models\Catalog\CatalogAuditLog;
use App\Models\User;
use App\Services\Catalog\CatalogExportQuery;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Mockery;
use PHPUnit\Framework\Attributes\DataProvider;
use RuntimeException;
use Tests\Concerns\BuildsCatalogExports;
use Tests\TestCase;

class CatalogExportJsonTest extends TestCase
{
    use BuildsCatalogExports;
    use RefreshDatabase;

    private function seedVariants(int $count): array
    {
        return collect(range(1, $count))->map(fn ($i) => $this->variant($this->family(['brand' => "Brand {$i}"]))->id)->sort()->values()->all();
    }

    public function test_json_pages_chain_through_next_after_without_gaps_or_duplicates(): void
    {
        $expected = $this->seedVariants(205);
        $this->actAsSuperAdmin();

        $first = $this->postJson(self::EXPORT, ['format' => 'json', 'limit' => 100])->assertOk();
        $this->assertSame(205, $first->json('total_estimate'));
        $this->assertSame(self::IDENTITY, array_keys($first->json('rows.0')));
        $this->assertSame(self::IDENTITY, $first->json('columns'));
        $exportId = $first->json('export_id');
        $this->assertSame([100, false], [CatalogAuditLog::sole()->properties['row_count'], CatalogAuditLog::sole()->properties['completed']]);
        $seen = collect($first->json('rows'))->pluck('variant_id');
        $after = $first->json('next_after');
        $pages = 1;
        while ($after !== null) {
            $page = $this->postJson(self::EXPORT, ['format' => 'json', 'limit' => 100, 'after' => $after, 'export_id' => $exportId])->assertOk();
            $this->assertArrayNotHasKey('total_estimate', $page->json());
            $seen = $seen->merge(collect($page->json('rows'))->pluck('variant_id'));
            $after = $page->json('next_after');
            $pages++;
        }

        $this->assertSame(3, $pages);
        $this->assertSame($expected, $seen->all());
        $this->assertSame(1, CatalogAuditLog::count());
        $this->assertSame(['format' => 'json', 'include_price_stats' => false, 'include_store_names' => false, 'filters' => ['search' => null, 'missing' => null, 'status' => 'active', 'source' => null], 'row_count' => 205, 'completed' => true], CatalogAuditLog::sole()->properties);
        $this->assertSame(0, DB::table('activity_logs')->count());
    }

    public function test_json_rows_carry_store_count_as_an_integer_and_prices_only_when_asked(): void
    {
        $variant = $this->variant($this->family());
        $this->realStore('lagos');
        $this->sell('lagos', $variant, '1234.50');
        $this->actAsSuperAdmin();

        $plain = $this->postJson(self::EXPORT, ['format' => 'json'])->assertOk()->json('rows.0');
        $priced = $this->postJson(self::EXPORT, ['format' => 'json', 'include_price_stats' => true])->assertOk()->json('rows.0');

        $this->assertSame(1, $plain['store_count']);
        $this->assertSame([...self::IDENTITY, ...self::PRICES, 'stores'], $this->postJson(self::EXPORT, ['format' => 'json', 'include_price_stats' => true, 'include_store_names' => true])->json('columns'));
        $this->assertArrayNotHasKey('price_min', $plain);
        $this->assertSame(['NGN', '1234.50', '1234.50', '1234.50', 1], [$priced['currency'], $priced['price_min'], $priced['price_avg'], $priced['price_max'], $priced['priced_stores']]);
    }

    public function test_continuation_pages_reuse_the_audited_options_and_cannot_widen_them(): void
    {
        $this->seedVariants(3);
        $this->actAsSuperAdmin();
        $first = $this->postJson(self::EXPORT, ['format' => 'json', 'limit' => 100])->assertOk();

        $page = $this->postJson(self::EXPORT, ['format' => 'json', 'after' => $first->json('rows.0.variant_id'), 'export_id' => $first->json('export_id'), 'include_price_stats' => true, 'include_store_names' => true])->assertOk();

        $this->assertSame(self::IDENTITY, array_keys($page->json('rows.0')));
        $this->assertCount(2, $page->json('rows'));
    }

    public function test_continuation_needs_a_live_export_of_the_same_admin(): void
    {
        $this->seedVariants(2);
        $this->actAsSuperAdmin();
        $first = $this->postJson(self::EXPORT, ['format' => 'json'])->assertOk();
        $after = $first->json('rows.0.variant_id');

        $this->postJson(self::EXPORT, ['format' => 'json', 'after' => $after])->assertStatus(422)->assertExactJson(['code' => 'catalog_export_invalid']);
        $this->postJson(self::EXPORT, ['format' => 'json', 'after' => $after, 'export_id' => (string) Str::uuid()])->assertStatus(422)->assertExactJson(['code' => 'catalog_export_expired']);

        $other = User::create(['first_name' => 'B', 'last_name' => 'Admin', 'email' => 'other-admin@dumosrx.com', 'password' => bcrypt('x'), 'role' => 'super_admin']);
        Sanctum::actingAs($other);
        $this->postJson(self::EXPORT, ['format' => 'json', 'after' => $after, 'export_id' => $first->json('export_id')])->assertStatus(422)->assertExactJson(['code' => 'catalog_export_expired']);

        $this->travel(61)->minutes();
        $this->actAsSuperAdmin();
        $this->postJson(self::EXPORT, ['format' => 'json', 'after' => $after, 'export_id' => $first->json('export_id')])->assertStatus(422)->assertExactJson(['code' => 'catalog_export_expired']);
        $this->assertSame(1, CatalogAuditLog::count());
    }

    public static function invalidBodies(): array
    {
        return [
            'no format' => [[]],
            'xlsx format' => [['format' => 'xlsx']],
            'bad flag' => [['format' => 'csv', 'include_price_stats' => 'maybe']],
            'long search' => [['format' => 'csv', 'filters' => ['search' => str_repeat('a', 101)]]],
            'unknown status' => [['format' => 'csv', 'filters' => ['status' => 'deleted']]],
            'unknown source' => [['format' => 'json', 'filters' => ['source' => "' or 1=1"]]],
            'limit too small' => [['format' => 'json', 'limit' => 99]],
            'limit too big' => [['format' => 'json', 'limit' => 1001]],
            'after not uuid' => [['format' => 'json', 'after' => 'zzz', 'export_id' => '0b6f3f0e-6f5b-4a39-9a2f-3f1d6a7c9e11']],
            'csv with after' => [['format' => 'csv', 'after' => '0b6f3f0e-6f5b-4a39-9a2f-3f1d6a7c9e11', 'export_id' => '0b6f3f0e-6f5b-4a39-9a2f-3f1d6a7c9e11']],
        ];
    }

    #[DataProvider('invalidBodies')]
    public function test_invalid_requests_get_a_fixed_code_and_write_no_audit(array $body): void
    {
        $this->actAsSuperAdmin();

        $this->postJson(self::EXPORT, $body)->assertStatus(422)->assertExactJson(['code' => 'catalog_export_invalid']);
        $this->assertSame(0, CatalogAuditLog::count());
    }

    public function test_guests_and_lower_roles_are_refused_and_nothing_is_audited(): void
    {
        $this->variant($this->family());

        $this->postJson(self::EXPORT, ['format' => 'csv'])->assertStatus(401);
        foreach (['agent', 'store_owner'] as $role) {
            Sanctum::actingAs(User::create(['first_name' => 'U', 'last_name' => $role, 'email' => "{$role}-x@dumosrx.com", 'password' => bcrypt('x'), 'role' => $role]));
            $this->postJson(self::EXPORT, ['format' => 'csv'])->assertStatus(403);
            $this->postJson(self::EXPORT, ['format' => 'json'])->assertStatus(403);
        }
        $this->assertSame(0, CatalogAuditLog::count());
    }

    public function test_starting_exports_is_throttled_but_continuation_pages_are_not_counted(): void
    {
        $this->seedVariants(2);
        $this->actAsSuperAdmin();
        $first = $this->postJson(self::EXPORT, ['format' => 'json'])->assertOk();
        foreach (range(1, 10) as $i) {
            $this->postJson(self::EXPORT, ['format' => 'json', 'after' => $first->json('rows.0.variant_id'), 'export_id' => $first->json('export_id')])->assertOk();
        }
        foreach (range(2, 6) as $i) {
            $this->postJson(self::EXPORT, ['format' => 'json'])->assertOk();
        }

        $this->postJson(self::EXPORT, ['format' => 'csv'])->assertStatus(429);
        $this->assertSame(6, CatalogAuditLog::count());
    }

    public function test_a_query_failure_returns_a_fixed_error_without_sql(): void
    {
        $this->variant($this->family());
        $this->actAsSuperAdmin();
        $query = Mockery::mock(CatalogExportQuery::class);
        $query->shouldReceive('count')->andThrow(new RuntimeException('SQLSTATE[42S02] select * from secret_table'));
        $this->app->instance(CatalogExportQuery::class, $query);

        $response = $this->postJson(self::EXPORT, ['format' => 'json'])->assertStatus(500);

        $this->assertSame(['error' => 'Catalog request failed.'], $response->json());
        $this->assertStringNotContainsString('secret_table', $response->getContent());
    }
}
