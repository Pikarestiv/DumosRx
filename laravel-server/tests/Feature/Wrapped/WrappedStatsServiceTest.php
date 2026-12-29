<?php

namespace Tests\Feature\Wrapped;

use App\Services\Wrapped\WrappedStatsService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Concerns\BuildsWrappedSales;
use Tests\TestCase;

class WrappedStatsServiceTest extends TestCase
{
    use BuildsWrappedSales, RefreshDatabase;

    private function stats(): WrappedStatsService
    {
        return app(WrappedStatsService::class);
    }

    public function test_the_year_follows_lagos_midnight_not_utc_midnight(): void
    {
        $store = $this->makeStore($this->makeOwner());
        $this->makeSale($store, '2026-12-31 23:30', 5000);
        $this->makeSale($store, '2027-01-01 00:30', 70000);
        $this->makeSale($store, '2025-12-31 23:30', 80000);
        $this->makeSale($store, '2026-01-01 00:10', 1000);

        $result = $this->stats()->forStore($store, 2026);

        $this->assertSame(2, $result['sales']);
        $this->assertSame(6000.0, $result['revenue']);
        $this->assertSame(['date' => '31/12/2026', 'revenue' => 5000.0], $result['best_day']);
        $this->assertSame(1, $this->stats()->forStore($store, 2025)['sales']);
        $this->assertSame(80000.0, $this->stats()->forStore($store, 2025)['revenue']);
    }

    public function test_voided_failed_refunded_and_unpaid_sales_are_excluded_and_partial_refunds_are_netted(): void
    {
        $owner = $this->makeOwner();
        $store = $this->makeStore($owner);
        $this->makeSale($store, '2026-03-01 10:00', 10000);
        $this->makeSale($store, '2026-03-01 11:00', 99000, ['deleted_at' => now()]);
        $this->makeSale($store, '2026-03-01 12:00', 88000, ['payment_status' => 'failed']);
        $refunded = $this->makeSale($store, '2026-03-01 13:00', 77000, ['payment_status' => 'refunded']);
        $this->makeReturn($refunded, $owner->id, 77000);
        $partial = $this->makeSale($store, '2026-03-02 09:00', 4000);
        $this->makeReturn($partial, $owner->id, 1500);
        $this->makeReturn($partial, $owner->id, 900, ['deleted_at' => now()]);
        $this->makeSale($store, '2026-03-03 09:00', 2000, ['payment_status' => 'pending']);

        $result = $this->stats()->forStore($store, 2026);

        $this->assertSame(2, $result['sales']);
        $this->assertSame(12500.0, $result['revenue']);
        $this->assertSame('01/03/2026', $result['best_day']['date']);
        $this->assertSame(10000.0, $result['best_day']['revenue']);
    }

    public function test_a_part_paid_sale_counts_only_the_amount_received_and_an_overpayment_never_exceeds_the_total(): void
    {
        $store = $this->makeStore($this->makeOwner());
        $this->makeSale($store, '2026-04-01 10:00', 100000, ['payment_status' => 'partial', 'amount_paid' => 30000]);
        $this->makeSale($store, '2026-04-01 11:00', 5000, ['amount_paid' => 10000]);

        $result = $this->stats()->forStore($store, 2026);

        $this->assertSame(2, $result['sales']);
        $this->assertSame(35000.0, $result['revenue']);
        $this->assertSame(35000.0, $result['best_day']['revenue']);
    }

    public function test_top_products_are_the_three_best_sellers_by_units_from_counted_sales_only(): void
    {
        $store = $this->makeStore($this->makeOwner());
        $para = $this->makeProduct($store, 'Paracetamol 500mg');
        $amox = $this->makeProduct($store, 'Amoxicillin 250mg');
        $vitc = $this->makeProduct($store, 'Vitamin C');
        $ors = $this->makeProduct($store, 'ORS Sachet');
        $this->makeSale($store, '2026-05-01 10:00', 1000, [], [$para => 10, $amox => 4]);
        $this->makeSale($store, '2026-05-02 10:00', 1000, [], [$para => 5, $vitc => 6, $ors => 1]);
        $this->makeSale($store, '2026-05-03 10:00', 1000, ['deleted_at' => now()], [$ors => 500]);

        $top = $this->stats()->forStore($store, 2026)['top_products'];

        $this->assertSame([
            ['name' => 'Paracetamol 500mg', 'units' => 15.0],
            ['name' => 'Vitamin C', 'units' => 6.0],
            ['name' => 'Amoxicillin 250mg', 'units' => 4.0],
        ], $top);
    }

    public function test_busiest_month_is_the_month_with_most_sales_in_lagos_time(): void
    {
        $store = $this->makeStore($this->makeOwner());
        $this->makeSale($store, '2026-02-10 10:00', 90000);
        $this->makeSale($store, '2026-07-01 00:20', 100);
        $this->makeSale($store, '2026-07-15 10:00', 100);

        $this->assertSame(['name' => 'July', 'sales' => 2], $this->stats()->forStore($store, 2026)['busiest_month']);
    }

    public function test_growth_is_omitted_without_meaningful_prior_year_data_and_shown_with_it(): void
    {
        $store = $this->makeStore($this->makeOwner());
        $this->makeSale($store, '2026-04-01 10:00', 15000);
        foreach (range(1, WrappedStatsService::MIN_PRIOR_YEAR_SALES - 1) as $i) {
            $this->makeSale($store, '2025-06-01 10:00', 200);
        }

        $this->assertNull($this->stats()->forStore($store, 2026)['growth_pct']);

        $this->makeSale($store, '2025-06-02 10:00', 200);

        $this->assertSame(50.0, $this->stats()->forStore($store, 2026)['growth_pct']);
    }

    public function test_a_store_with_no_counted_sales_in_the_year_has_no_section(): void
    {
        $store = $this->makeStore($this->makeOwner());
        $this->makeSale($store, '2025-06-01 10:00', 5000);
        $this->makeSale($store, '2026-06-01 10:00', 5000, ['deleted_at' => now()]);

        $this->assertNull($this->stats()->forStore($store, 2026));
    }

    public function test_an_owner_summary_combines_stores_per_currency_and_drops_empty_stores(): void
    {
        $owner = $this->makeOwner();
        $lagos = $this->makeStore($owner, 'Lagos Branch');
        $abuja = $this->makeStore($owner, 'Abuja Branch');
        $douala = $this->makeStore($owner, 'Douala Branch', ['currency' => 'XAF']);
        $empty = $this->makeStore($owner, 'Quiet Branch');
        $this->makeSale($lagos, '2026-02-01 10:00', 3000);
        $this->makeSale($abuja, '2026-02-01 10:00', 2000);
        $this->makeSale($douala, '2026-02-01 10:00', 9000);
        $this->makeSale($lagos, '2026-02-01 11:00', 7000, ['store_id' => null]);

        $summary = $this->stats()->forOwner($owner, collect([$lagos, $abuja, $douala, $empty]), 2026);

        $this->assertSame(['Lagos Branch', 'Abuja Branch', 'Douala Branch'], array_column($summary['stores'], 'store_name'));
        $this->assertSame(3, $summary['sales']);
        $this->assertEquals(['XAF' => 9000.0, 'NGN' => 5000.0], $summary['revenue']);
    }

    public function test_a_demo_store_does_not_stop_the_one_real_store_being_credited_with_legacy_sales(): void
    {
        $owner = $this->makeOwner();
        $real = $this->makeStore($owner, 'Real Branch');
        $this->makeStore($owner, 'Demo Branch', ['is_demo' => true]);
        $this->makeSale($real, '2026-02-01 10:00', 3000);
        $this->makeSale($real, '2026-02-01 11:00', 7000, ['store_id' => null]);

        $summary = $this->stats()->forOwner($owner, collect([$real]), 2026);

        $this->assertSame(2, $summary['sales']);
        $this->assertEquals(['NGN' => 10000.0], $summary['revenue']);
    }
}
