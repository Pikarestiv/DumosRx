<?php

namespace Tests\Feature\Catalog;

use App\Models\Catalog\CatalogAuditLog;
use App\Models\Catalog\CatalogFieldValue;
use App\Services\Catalog\CatalogExportService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\Concerns\AssertsStoreTablesUntouched;
use Tests\Concerns\BuildsCatalogExports;
use Tests\TestCase;

class CatalogExportCsvTest extends TestCase
{
    use AssertsStoreTablesUntouched;
    use BuildsCatalogExports;
    use RefreshDatabase;

    public function test_default_export_is_identity_only_with_one_row_per_variant(): void
    {
        $family = $this->family(['manufacturer' => 'GSK']);
        $small = $this->variant($family, ['pack_size' => '12', 'barcode' => '6150001', 'nafdac_number' => 'A4-1']);
        $large = $this->variant($family, ['pack_size' => '24']);
        $this->realStore('Lagos Pharmacy');
        $this->sell('Lagos Pharmacy', $small, '9876.00');
        $this->actAsSuperAdmin();

        $response = $this->exportCsv()->assertOk();
        $csv = $this->parseCsv($response);

        $this->assertStringStartsWith("\xEF\xBB\xBF", $csv['raw']);
        $this->assertSame('text/csv; charset=UTF-8', $response->headers->get('Content-Type'));
        $this->assertMatchesRegularExpression('/^attachment; filename="?dumosrx-catalog-\d{4}-\d{2}-\d{2}-\d{4}\.csv"?$/', (string) $response->headers->get('Content-Disposition'));
        $this->assertSame(self::IDENTITY, $csv['header']);
        $this->assertCount(2, $csv['rows']);
        $rows = collect($csv['rows'])->keyBy('variant_id');
        $this->assertSame([
            'family_id' => $family->id, 'variant_id' => $small->id, 'brand' => 'Panadol', 'generic_name' => 'Paracetamol', 'strength' => '500mg',
            'dosage_form' => 'Tablet', 'manufacturer' => 'GSK', 'category' => 'Uncategorised', 'pack_size' => '12', 'barcode' => '6150001',
            'nafdac_number' => 'A4-1', 'status' => 'active', 'store_count' => '1',
        ], $rows[$small->id]);
        $this->assertSame('0', $rows[$large->id]['store_count']);
        $this->assertStringNotContainsString('9876', $csv['raw']);
        $this->assertStringNotContainsString('Lagos Pharmacy', $csv['raw']);
    }

    public function test_resolved_category_comes_from_your_override(): void
    {
        $family = $this->family(['category' => 'Old']);
        $this->variant($family);
        CatalogFieldValue::create(['owner_type' => 'product', 'owner_id' => $family->id, 'field' => 'category', 'value' => 'Analgesics', 'source' => 'You']);
        $this->actAsSuperAdmin();

        $this->assertSame('Analgesics', $this->parseCsv($this->exportCsv())['rows'][0]['category']);
    }

    public function test_price_stats_emit_one_row_per_currency_never_mixed_and_skip_zero_and_demo_prices(): void
    {
        $family = $this->family();
        $sold = $this->variant($family, ['pack_size' => '12']);
        $unpriced = $this->variant($family, ['pack_size' => '24']);
        $this->realStore('lagos');
        $this->realStore('abuja');
        $this->realStore('douala', 'XAF');
        $this->realStore('demo', 'NGN', true);
        $this->sell('lagos', $sold, '100.00');
        $this->sell('abuja', $sold, '201.00');
        $this->sell('douala', $sold, '5000.00');
        $this->sell('demo', $sold, '1.00');
        $this->sell('lagos', $unpriced, '0.00');
        $this->actAsSuperAdmin();

        $csv = $this->parseCsv($this->exportCsv(['include_price_stats' => true]));

        $this->assertSame([...self::IDENTITY, ...self::PRICES], $csv['header']);
        $soldRows = collect($csv['rows'])->where('variant_id', $sold->id)->keyBy('currency');
        $this->assertSame(['NGN', 'XAF'], $soldRows->keys()->sort()->values()->all());
        $this->assertSame(['100.00', '150.50', '201.00', '2'], [$soldRows['NGN']['price_min'], $soldRows['NGN']['price_avg'], $soldRows['NGN']['price_max'], $soldRows['NGN']['priced_stores']]);
        $this->assertSame(['5000.00', '5000.00', '5000.00', '1'], [$soldRows['XAF']['price_min'], $soldRows['XAF']['price_avg'], $soldRows['XAF']['price_max'], $soldRows['XAF']['priced_stores']]);
        $this->assertSame('4', $soldRows['NGN']['store_count']);
        $empty = collect($csv['rows'])->where('variant_id', $unpriced->id)->values();
        $this->assertCount(1, $empty);
        $this->assertSame(['', '', '', '', ''], array_values(array_intersect_key($empty[0], array_flip(self::PRICES))));
    }

    public function test_store_names_exclude_demo_stores_and_cap_at_twenty(): void
    {
        $family = $this->family();
        $busy = $this->variant($family, ['pack_size' => '12']);
        $quiet = $this->variant($family, ['pack_size' => '24']);
        foreach (range(1, 22) as $i) {
            $name = sprintf('Store %02d', $i);
            $this->realStore($name);
            $this->sell($name, $busy, '10.00');
        }
        $this->realStore('Hidden Demo', 'NGN', true);
        $this->sell('Hidden Demo', $quiet, '10.00');
        $this->realStore('Only One');
        $this->sell('Only One', $quiet, '10.00');
        $this->actAsSuperAdmin();

        $csv = $this->parseCsv($this->exportCsv(['include_store_names' => true]));

        $this->assertSame([...self::IDENTITY, 'stores'], $csv['header']);
        $rows = collect($csv['rows'])->keyBy('variant_id');
        $expected = implode('; ', array_map(fn ($i) => sprintf('Store %02d', $i), range(1, 20))).'; +2 more';
        $this->assertSame($expected, $rows[$busy->id]['stores']);
        $this->assertSame('Only One', $rows[$quiet->id]['stores']);
        $this->assertSame('2', $rows[$quiet->id]['store_count']);
    }

    public function test_both_switches_put_price_columns_before_store_names(): void
    {
        $this->variant($this->family());
        $this->actAsSuperAdmin();

        $this->assertSame([...self::IDENTITY, ...self::PRICES, 'stores'], $this->parseCsv($this->exportCsv(['include_price_stats' => true, 'include_store_names' => true]))['header']);
    }

    public function test_hostile_names_are_neutralised_but_numbers_are_not(): void
    {
        $hostile = ['=HYPERLINK("http://evil","x")', '+1+1', '-2', '@SUM(A1)', "\t=cmd", "\r=cmd", ' =cmd', '  +1', "\u{FEFF}=cmd"];
        $variants = [];
        foreach ($hostile as $i => $brand) {
            $variants[$brand] = $this->variant($this->family(['brand' => $brand, 'strength' => (string) $i]));
        }
        $this->realStore('=evil()');
        $this->sell('=evil()', $variants['+1+1'], '50.00');
        $this->actAsSuperAdmin();

        $rows = collect($this->parseCsv($this->exportCsv(['include_price_stats' => true, 'include_store_names' => true]))['rows']);

        foreach ($hostile as $brand) {
            $this->assertSame("'".$brand, $rows->firstWhere('variant_id', $variants[$brand]->id)['brand']);
        }
        $priced = $rows->firstWhere('variant_id', $variants['+1+1']->id);
        $this->assertSame("'=evil()", $priced['stores']);
        $this->assertSame('50.00', $priced['price_min']);
        $this->assertSame("'-2", $rows->firstWhere('variant_id', $variants['-2']->id)['brand']);
    }

    public function test_filters_apply_and_archived_rows_are_excluded_by_default(): void
    {
        $live = $this->family(['brand' => 'Panadol']);
        $liveVariant = $this->variant($live);
        $archivedVariant = $this->variant($live, ['pack_size' => '48', 'status' => 'archived']);
        $gone = $this->family(['brand' => 'Retired', 'status' => 'archived']);
        $goneVariant = $this->variant($gone);
        $other = $this->variant($this->family(['brand' => 'Zyrtec', 'generic_name' => 'Cetirizine']));
        $this->actAsSuperAdmin();

        $ids = fn (array $filters) => collect($this->parseCsv($this->exportCsv(['filters' => $filters]))['rows'])->pluck('variant_id')->sort()->values()->all();

        $this->assertEqualsCanonicalizing([$liveVariant->id, $other->id], $ids([]));
        $this->assertEqualsCanonicalizing([$archivedVariant->id, $goneVariant->id], $ids(['status' => 'archived']));
        $this->assertCount(4, $ids(['status' => 'all']));
        $this->assertSame([$other->id], $ids(['search' => 'Zyr']));
    }

    public function test_keyset_chunks_return_every_row_exactly_once_with_bounded_queries(): void
    {
        $this->app->when(CatalogExportService::class)->needs('$chunk')->give(2);
        $expected = [];
        foreach (range(1, 7) as $i) {
            $expected[] = $this->variant($this->family(['brand' => "Brand {$i}"]))->id;
        }
        $this->actAsSuperAdmin();
        $response = $this->exportCsv(['include_price_stats' => true, 'include_store_names' => true]);

        DB::enableQueryLog();
        $rows = $this->parseCsv($response)['rows'];
        $queries = count(DB::getQueryLog());

        $this->assertSame(collect($expected)->sort()->values()->all(), collect($rows)->pluck('variant_id')->all());
        $this->assertLessThanOrEqual(4 * 7 + 2, $queries);
    }

    public function test_exactly_one_audit_row_records_options_and_row_count_without_data(): void
    {
        $family = $this->family(['brand' => 'SecretBrand']);
        $variant = $this->variant($family);
        $this->realStore('Secret Store');
        $this->sell('Secret Store', $variant, '9876.00');
        $admin = $this->actAsSuperAdmin();

        $this->assertStoreTablesUntouched(function () {
            $this->parseCsv($this->exportCsv(['include_price_stats' => true, 'include_store_names' => true, 'filters' => ['status' => 'all', 'source' => 'Store', 'missing' => 'barcode']]));
        });

        $log = CatalogAuditLog::sole();
        $this->assertSame('CATALOG_EXPORT', $log->action);
        $this->assertSame($admin->id, $log->actor_id);
        $this->assertSame([
            'format' => 'csv', 'include_price_stats' => true, 'include_store_names' => true,
            'filters' => ['search' => null, 'missing' => 'barcode', 'status' => 'all', 'source' => 'Store'], 'row_count' => 1, 'completed' => true,
        ], $log->properties);
        $encoded = json_encode($log->toArray());
        foreach (['SecretBrand', 'Secret Store', '9876'] as $data) {
            $this->assertStringNotContainsString($data, $encoded);
        }
        $this->assertSame(0, DB::table('activity_logs')->count());
    }

    public function test_csv_never_carries_cost_stock_or_supplier(): void
    {
        $this->variant($this->family());
        $this->actAsSuperAdmin();

        $header = $this->parseCsv($this->exportCsv(['include_price_stats' => true, 'include_store_names' => true]))['header'];

        foreach ($header as $column) {
            $this->assertDoesNotMatchRegularExpression('/cost|stock|quantity|supplier/i', $column);
        }
    }
}
