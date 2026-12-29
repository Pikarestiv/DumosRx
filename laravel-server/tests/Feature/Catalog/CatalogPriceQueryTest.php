<?php

namespace Tests\Feature\Catalog;

use App\Models\Catalog\CatalogMatch;
use App\Models\Catalog\CatalogProduct;
use App\Models\Catalog\CatalogVariant;
use App\Models\Store;
use App\Models\User;
use App\Services\Catalog\CatalogQueryService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\Concerns\BuildsCatalogEntries;
use Tests\TestCase;

class CatalogPriceQueryTest extends TestCase
{
    use BuildsCatalogEntries;
    use RefreshDatabase;

    private function realStore(string $name, string $currency = 'NGN', bool $demo = false): Store
    {
        $owner = User::first() ?? User::create(['first_name' => 'Owner', 'last_name' => 'A', 'email' => 'owner@dumosrx.com', 'password' => bcrypt('password'), 'role' => 'store_owner']);
        $store = Store::create(['user_id' => $owner->id, 'name' => $name, 'store_slug' => $name, 'device_id' => 'WEB-'.$name, 'currency' => $currency]);
        $store->forceFill(['is_demo' => $demo])->save();
        $this->storeIds[$name] = $store->id;

        return $store;
    }

    private function sell(string $store, CatalogVariant $variant, ?string $price, array $fields = []): void
    {
        $observation = $this->observe($store, ['selling_price' => $price] + $fields);
        CatalogMatch::create(['observation_id' => $observation->id, 'variant_id' => $variant->id, 'confidence' => 'high', 'differences' => ['family' => ['name'], 'variant' => []]]);
    }

    private function row(CatalogProduct $family): array
    {
        return collect(app(CatalogQueryService::class)->list([], 1)->items())->firstWhere('id', $family->id);
    }

    private function detail(CatalogProduct $family): array
    {
        return app(CatalogQueryService::class)->detail($family->id);
    }

    public function test_list_price_is_aggregated_per_currency_and_never_mixed(): void
    {
        $family = $this->family();
        $variant = $this->variant($family);
        $this->realStore('lagos', 'NGN');
        $this->realStore('abuja', 'NGN');
        $this->realStore('douala', 'XAF');
        $this->sell('lagos', $variant, '100.00');
        $this->sell('abuja', $variant, '201.00');
        $this->sell('douala', $variant, '5000.00');

        $this->assertSame([
            ['currency' => 'NGN', 'min' => '100.00', 'avg' => '150.50', 'max' => '201.00', 'stores' => 2],
            ['currency' => 'XAF', 'min' => '5000.00', 'avg' => '5000.00', 'max' => '5000.00', 'stores' => 1],
        ], $this->row($family)['price']);
    }

    public function test_average_is_rounded_to_two_decimals(): void
    {
        $family = $this->family();
        $variant = $this->variant($family);
        foreach (['a' => '100.00', 'b' => '100.00', 'c' => '100.01'] as $name => $price) {
            $this->realStore($name);
            $this->sell($name, $variant, $price);
        }

        $this->assertSame('100.00', $this->row($family)['price'][0]['avg']);
        $this->assertSame(3, $this->row($family)['price'][0]['stores']);
    }

    public function test_demo_stores_removed_observations_and_null_prices_are_excluded_from_stats(): void
    {
        $family = $this->family();
        $variant = $this->variant($family);
        foreach (['real', 'demo', 'gone', 'free'] as $name) {
            $this->realStore($name, 'NGN', $name === 'demo');
        }
        $this->sell('real', $variant, '100.00');
        $this->sell('demo', $variant, '9999.00');
        $this->sell('gone', $variant, '1.00', ['removed_at' => now()]);
        $this->sell('free', $variant, null);

        $this->assertSame([['currency' => 'NGN', 'min' => '100.00', 'avg' => '100.00', 'max' => '100.00', 'stores' => 1]], $this->row($family)['price']);
        $this->assertSame($this->row($family)['price'], $this->detail($family)['price']);
    }

    public function test_zero_prices_do_not_count_as_prices(): void
    {
        $family = $this->family();
        $variant = $this->variant($family);
        foreach (['paid', 'unpriced'] as $name) {
            $this->realStore($name);
        }
        $this->sell('paid', $variant, '100.00');
        $this->sell('unpriced', $variant, '0.00');

        $this->assertSame([['currency' => 'NGN', 'min' => '100.00', 'avg' => '100.00', 'max' => '100.00', 'stores' => 1]], $this->row($family)['price']);
        $this->assertContains('0.00', array_column($this->detail($family)['store_differences'], 'selling_price'));
    }

    public function test_average_rounds_half_up_on_the_exact_decimal(): void
    {
        $family = $this->family();
        $variant = $this->variant($family);
        foreach (['a' => '100.00', 'b' => '100.01'] as $name => $price) {
            $this->realStore($name);
            $this->sell($name, $variant, $price);
        }

        $this->assertSame('100.01', $this->row($family)['price'][0]['avg']);
    }

    public function test_large_sums_keep_exact_cents(): void
    {
        $family = $this->family();
        $variant = $this->variant($family);
        $store = $this->realStore('big');
        $observation = $this->observe('big', ['selling_price' => '99999999.99']);
        $rows = [];
        foreach (range(1, 10000) as $n) {
            $rows[] = ['id' => (string) \Illuminate\Support\Str::uuid(), 'store_id' => $store->id, 'store_product_id' => (string) \Illuminate\Support\Str::uuid()] + array_diff_key($observation->getAttributes(), ['id' => 1, 'store_id' => 1, 'store_product_id' => 1]);
        }
        foreach (array_chunk($rows, 500) as $chunk) {
            DB::table('catalog_observations')->insert($chunk);
        }
        DB::table('catalog_matches')->insert(array_map(fn ($r) => ['observation_id' => $r['id'], 'variant_id' => $variant->id, 'confidence' => 'high'], $rows));

        $this->assertSame([['currency' => 'NGN', 'min' => '99999999.99', 'avg' => '99999999.99', 'max' => '99999999.99', 'stores' => 1]], $this->row($family)['price']);
    }

    public function test_empty_currency_is_reported_as_ngn(): void
    {
        $family = $this->family();
        $variant = $this->variant($family);
        $this->realStore('blank', '');
        $this->sell('blank', $variant, '50.00');

        $this->assertSame('NGN', $this->row($family)['price'][0]['currency']);
        $this->assertSame('NGN', $this->detail($family)['store_differences'][0]['currency']);
    }

    public function test_soft_deleted_stores_are_excluded_from_price_stats(): void
    {
        $family = $this->family();
        $variant = $this->variant($family);
        $this->realStore('live');
        $closed = $this->realStore('closed');
        $this->sell('live', $variant, '100.00');
        $this->sell('closed', $variant, '900.00');
        $closed->delete();

        $this->assertSame([['currency' => 'NGN', 'min' => '100.00', 'avg' => '100.00', 'max' => '100.00', 'stores' => 1]], $this->row($family)['price']);
    }

    public function test_family_without_priced_observations_has_empty_price(): void
    {
        $family = $this->family();
        $variant = $this->variant($family);
        $this->realStore('a');
        $this->sell('a', $variant, null);

        $this->assertSame([[], [], []], [$this->row($family)['price'], $this->detail($family)['price'], $this->detail($family)['variants'][0]['price']]);
        $this->assertSame([], $this->row($this->family(['brand' => 'Lonely']))['price']);
    }

    public function test_detail_has_family_and_per_variant_prices(): void
    {
        $family = $this->family();
        $twelve = $this->variant($family, ['pack_size' => '12']);
        $twentyFour = $this->variant($family, ['pack_size' => '24']);
        $this->realStore('a');
        $this->realStore('b');
        $this->sell('a', $twelve, '100.00');
        $this->sell('b', $twentyFour, '300.00');

        $detail = $this->detail($family);

        $this->assertSame([['currency' => 'NGN', 'min' => '100.00', 'avg' => '200.00', 'max' => '300.00', 'stores' => 2]], $detail['price']);
        $byVariant = array_column($detail['variants'], 'price', 'id');
        $this->assertSame('100.00', $byVariant[$twelve->id][0]['max']);
        $this->assertSame('300.00', $byVariant[$twentyFour->id][0]['min']);
    }

    public function test_per_store_rows_carry_name_currency_price_and_demo_flag_and_follow_renames(): void
    {
        $family = $this->family();
        $variant = $this->variant($family);
        $store = $this->realStore('Lagos Pharmacy', 'NGN');
        $this->realStore('Demo Pharmacy', 'NGN', true);
        $this->sell('Lagos Pharmacy', $variant, '120.50');
        $this->sell('Demo Pharmacy', $variant, '80.00');

        $rows = collect($this->detail($family)['store_differences'])->keyBy('store_name');

        $this->assertSame(['NGN', '120.50', false], [$rows['Lagos Pharmacy']['currency'], $rows['Lagos Pharmacy']['selling_price'], $rows['Lagos Pharmacy']['is_demo']]);
        $this->assertSame([true, '80.00'], [$rows['Demo Pharmacy']['is_demo'], $rows['Demo Pharmacy']['selling_price']]);
        $this->assertSame(2, $this->detail($family)['store_count']);

        $store->forceFill(['name' => 'Renamed'])->save();

        $this->assertContains('Renamed', array_column($this->detail($family)['store_differences'], 'store_name'));
    }

    public function test_possible_match_rows_carry_store_name_currency_and_price(): void
    {
        $family = $this->family();
        $variant = $this->variant($family);
        $this->realStore('Lagos', 'NGN');
        $observation = $this->observe('Lagos', ['selling_price' => '75.00']);
        CatalogMatch::create(['observation_id' => $observation->id, 'variant_id' => null, 'confidence' => 'possible', 'differences' => ['family' => ['strength'], 'candidate_family_ids' => [$family->id], 'candidate_variant_ids' => [$variant->id]]]);

        $row = app(CatalogQueryService::class)->possibleMatches(1)->items()[0];

        $this->assertSame(['Lagos', 'NGN', '75.00'], [$row['store_name'], $row['currency'], $row['selling_price']]);
    }

    public function test_price_query_count_is_constant_between_one_and_fifty_priced_families(): void
    {
        $this->realStore('a');
        $this->seedPriced(1);
        $one = $this->listQueryCount();
        $this->seedPriced(49, 1);

        $this->assertSame($one, $this->listQueryCount());
        $this->assertSame(50, count(app(CatalogQueryService::class)->list([], 1)->items()));
    }

    private function seedPriced(int $count, int $offset = 0): void
    {
        foreach (range(1, $count) as $n) {
            $family = $this->family(['brand' => sprintf('Brand %03d', $n + $offset)]);
            $this->sell('a', $this->variant($family), '10.00');
        }
    }

    private function listQueryCount(): int
    {
        DB::flushQueryLog();
        DB::enableQueryLog();
        app(CatalogQueryService::class)->list([], 1);
        $count = count(DB::getQueryLog());
        DB::disableQueryLog();

        return $count;
    }
}
