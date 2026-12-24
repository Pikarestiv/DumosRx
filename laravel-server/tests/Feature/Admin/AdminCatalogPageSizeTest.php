<?php

namespace Tests\Feature\Admin;

use App\Models\Catalog\CatalogMatch;
use App\Models\User;
use App\Services\Catalog\CatalogQueryService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Laravel\Sanctum\Sanctum;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Concerns\BuildsCatalogEntries;
use Tests\TestCase;

class AdminCatalogPageSizeTest extends TestCase
{
    use BuildsCatalogEntries;
    use RefreshDatabase;

    private const BASE = '/api/v1/admin/catalog';

    private function superAdmin(): void
    {
        Sanctum::actingAs(User::create(['first_name' => 'U', 'last_name' => 'S', 'email' => 'sa@dumosrx.com', 'password' => bcrypt('x'), 'role' => 'super_admin']));
    }

    private function seedCatalog(int $count): void
    {
        $family = $this->family(['brand' => 'Panadol']);
        $variant = $this->variant($family);
        foreach (range(1, $count) as $n) {
            $this->family(['brand' => sprintf('Brand %03d', $n), 'generic_name' => "G{$n}"]);
            CatalogMatch::create(['observation_id' => $this->observe("s{$n}", ['name' => "Candidate {$n}"])->id, 'variant_id' => null, 'confidence' => 'possible', 'differences' => ['family' => ['strength'], 'candidate_family_ids' => [$family->id], 'candidate_variant_ids' => [$variant->id]]]);
        }
    }

    public static function sizes(): array
    {
        return ['ten' => [10, 6], 'twenty five' => [25, 3], 'fifty' => [50, 2]];
    }

    #[DataProvider('sizes')]
    public function test_each_allowed_size_returns_that_many_rows_on_both_lists(int $size, int $lastPage): void
    {
        $this->seedCatalog(120);
        $this->superAdmin();

        $list = $this->getJson(self::BASE."?per_page={$size}")->assertOk();
        $this->assertCount($size, $list->json('data'));
        $this->assertSame(121, $list->json('total'));
        $this->assertSame((int) ceil(121 / $size), $list->json('last_page'));
        $this->assertSame($size, $list->json('per_page'));

        $matches = $this->getJson(self::BASE."/possible-matches?per_page={$size}")->assertOk();
        $this->assertCount($size, $matches->json('matches.data'));
        $this->assertSame(120, $matches->json('matches.total'));
        $this->assertSame((int) ceil(120 / $size), $matches->json('matches.last_page'));
        $this->assertSame($size, $matches->json('matches.per_page'));
    }

    public function test_pages_do_not_overlap_at_a_smaller_size_and_order_is_stable(): void
    {
        $this->seedCatalog(30);
        $this->superAdmin();

        $ids = [];
        foreach ([1, 2, 3] as $page) {
            $ids = array_merge($ids, array_column($this->getJson(self::BASE."?per_page=10&page={$page}")->json('data'), 'id'));
        }
        $all = array_column($this->getJson(self::BASE.'?per_page=50')->json('data'), 'id');

        $this->assertSame(array_slice($all, 0, 30), $ids);
    }

    public function test_omitting_per_page_defaults_to_fifty(): void
    {
        $this->seedCatalog(55);
        $this->superAdmin();

        $this->assertCount(50, $this->getJson(self::BASE)->json('data'));
        $this->assertCount(50, $this->getJson(self::BASE.'/possible-matches')->json('matches.data'));
    }

    public static function badSizes(): array
    {
        return ['over' => ['100'], 'huge' => ['1000'], 'zero' => ['0'], 'negative' => ['-10'], 'text' => ['abc'], 'unlisted' => ['15'], 'decimal' => ['10.5'], 'array' => ['[]=10']];
    }

    #[DataProvider('badSizes')]
    public function test_other_sizes_are_rejected_on_both_lists(string $value): void
    {
        $this->superAdmin();
        $query = str_contains($value, '[') ? "per_page{$value}" : "per_page={$value}";

        $this->getJson(self::BASE."?{$query}")->assertStatus(422)->assertJsonValidationErrors('per_page');
        $this->getJson(self::BASE."/possible-matches?{$query}")->assertStatus(422)->assertJsonValidationErrors('per_page');
    }

    public function test_query_count_is_constant_across_sizes(): void
    {
        $this->seedCatalog(60);
        $service = app(CatalogQueryService::class);
        $counts = [];
        foreach ([10, 25, 50] as $size) {
            DB::flushQueryLog();
            DB::enableQueryLog();
            $service->list([], 1, $size);
            $service->possibleMatches(1, $size);
            $counts[$size] = count(DB::getQueryLog());
        }

        $this->assertCount(1, array_unique($counts));
    }

    public function test_service_never_exceeds_the_maximum_size(): void
    {
        $this->seedCatalog(60);
        $service = app(CatalogQueryService::class);

        $this->assertCount(50, $service->list([], 1, 500)->items());
        $this->assertCount(50, $service->possibleMatches(1, 500)->items());
    }

    public function test_size_selection_does_not_widen_roles_or_the_key_set(): void
    {
        $this->seedCatalog(3);
        $this->getJson(self::BASE.'?per_page=10')->assertUnauthorized();

        Sanctum::actingAs(User::create(['first_name' => 'U', 'last_name' => 'O', 'email' => 'o@dumosrx.com', 'password' => bcrypt('x'), 'role' => 'store_owner']));
        $this->getJson(self::BASE.'?per_page=10')->assertForbidden();
        $this->getJson(self::BASE.'/possible-matches?per_page=10')->assertForbidden();
    }
}
