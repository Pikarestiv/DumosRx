<?php

namespace Tests\Feature\Admin;

use App\Models\PurchaseOrder;
use App\Models\Supplier;
use App\Services\Admin\StoreActivity\StoreActivityFeed;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use PHPUnit\Framework\Attributes\Test;
use Tests\Feature\Concerns\BuildsStoreActivity;
use Tests\TestCase;

class AdminStoreActivityWordingTest extends TestCase
{
    use BuildsStoreActivity;
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpStoreActivity();
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    private function at(string $time): Carbon
    {
        return Carbon::parse("2026-12-24 {$time}", 'UTC');
    }

    private function only($response): array
    {
        $events = $this->events($response->assertOk());
        $this->assertCount(1, $events);

        return $events[0];
    }

    #[Test]
    public function eighteen_back_to_back_sales_by_two_cashiers_are_one_line_with_counts_per_cashier(): void
    {
        $chinedu = $this->person('cashier', 'Chinedu', 'Okoro', $this->store);
        $blessing = $this->person('cashier', 'Blessing', 'Eze', $this->store);
        foreach (range(0, 17) as $i) {
            $this->sale($i % 3 === 2 || $i >= 15 ? $blessing : $chinedu, $this->at('08:05:00')->addMinutes($i * 4), 2000 + $i * 100, lines: 1);
        }

        $event = $this->only($this->activity($this->superAdmin));

        $this->assertSame(['18 sales', 'Chinedu 10, Blessing 8', '08:05', '09:13'], [$event['title'], $event['detail'], $event['start_time'], $event['end_time']]);
        $this->assertSame(['₦51,300', 51300.0], [$event['total'], (float) $event['total_raw']]);
    }

    #[Test]
    public function more_than_three_cashiers_list_the_top_three_then_how_many_more(): void
    {
        $plan = ['Amaka' => 4, 'Bayo' => 3, 'Chidi' => 2, 'Dayo' => 1, 'Efe' => 1];
        $minute = 0;
        foreach ($plan as $name => $sales) {
            $cashier = $this->person('cashier', $name, 'Till', $this->store);
            foreach (range(1, $sales) as $_) {
                $this->sale($cashier, $this->at('08:00:00')->addMinutes($minute++), lines: 1);
            }
        }

        $this->assertSame('Amaka 4, Bayo 3, Chidi 2 +2 more', $this->only($this->activity($this->superAdmin))['detail']);
    }

    #[Test]
    public function the_sale_total_is_left_out_for_a_platform_admin(): void
    {
        $this->sale($this->owner, $this->at('08:00:00'), 5000);

        $event = $this->only($this->activity($this->adminWith(['view_platform_data'])));

        $this->assertSame('1 sale', $event['title']);
        $this->assertArrayNotHasKey('total', $event);
        $this->assertArrayNotHasKey('total_raw', $event);
    }

    #[Test]
    public function a_voided_sale_is_counted_and_named_but_left_out_of_the_total(): void
    {
        $this->sale($this->owner, $this->at('08:00:00'), 1000);
        $this->sale($this->owner, $this->at('08:01:00'), 2500)->delete();
        $this->sale($this->owner, $this->at('08:02:00'), 1500);

        $event = $this->only($this->activity($this->superAdmin));

        $this->assertSame(['3 sales, 1 voided', '₦2,500', 3], [$event['title'], $event['total'], $event['count']]);
    }

    #[Test]
    public function a_delivery_names_how_many_products_and_the_supplier(): void
    {
        $blessing = $this->person('cashier', 'Blessing', 'Eze', $this->store);
        $supplier = Supplier::create(['name' => 'Sample Supplier', 'user_id' => $this->owner->id]);
        $order = PurchaseOrder::create(['order_number' => 'PO-1', 'supplier_id' => $supplier->id, 'ordered_by' => $this->owner->id, 'order_date' => now()]);
        $this->pushed('RECEIVE_PO', 'purchase_orders', $blessing, $this->at('10:00:00'), ['record_id' => $order->id, 'details' => json_encode(['total_items' => 12])]);

        $event = $this->only($this->activity($this->superAdmin, '?kind=stock'));

        $this->assertSame(['stock_received', 'Stock received, 12 products', 'Blessing, from Sample Supplier'], [$event['type'], $event['title'], $event['detail']]);
    }

    #[Test]
    public function a_delivery_without_a_known_order_or_count_keeps_the_plain_words(): void
    {
        $this->pushed('RECEIVE_PO', 'purchase_orders', $this->owner, $this->at('10:00:00'));

        $event = $this->only($this->activity($this->superAdmin));

        $this->assertSame(['Stock received', 'Ada'], [$event['title'], $event['detail']]);
    }

    #[Test]
    public function eight_selling_price_edits_read_as_prices_changed_and_a_mixed_run_as_products_changed(): void
    {
        $ifeanyi = $this->person('cashier', 'Ifeanyi', 'Obi', $this->store);
        foreach (range(1, 8) as $i) {
            $this->pushed('UPDATE', 'products', $ifeanyi, $this->at('11:00:00')->addSeconds($i), ['details' => json_encode(['selling_price' => 100 * $i])]);
        }
        $this->pushed('LOGIN', 'users', $this->owner, $this->at('11:30:00'));
        $this->pushed('UPDATE', 'products', $ifeanyi, $this->at('12:00:00'), ['details' => ['selling_price' => 300]]);
        $this->pushed('UPDATE', 'products', $ifeanyi, $this->at('12:00:01'), ['details' => json_encode(['name' => 'Renamed'])]);

        $events = $this->events($this->activity($this->superAdmin)->assertOk());

        $this->assertSame([
            ['products_changed', '2 products changed', 'Ifeanyi'],
            ['signed_in', 'Ada Owner signed in', null],
            ['prices_changed', '8 prices changed', 'Ifeanyi'],
        ], array_map(fn ($e) => [$e['type'], $e['title'], $e['detail']], $events));
    }

    #[Test]
    public function sign_ins_name_the_person_and_failed_attempts_add_up(): void
    {
        $chinedu = $this->person('cashier', 'Chinedu', 'Okoro', $this->store);
        $this->pushed('LOGIN_FAILED', 'users', $chinedu, $this->at('07:00:00'), ['occurrence_count' => 2]);
        $this->pushed('LOGIN_FAILED', 'users', $chinedu, $this->at('07:01:00'));
        $this->pushed('LOGIN', 'users', $chinedu, $this->at('07:02:00'));

        $events = $this->events($this->activity($this->superAdmin, '?kind=people')->assertOk());

        $this->assertSame([
            ['Chinedu Okoro signed in', null],
            ['3 failed sign-ins', null],
        ], array_map(fn ($e) => [$e['title'], $e['detail']], $events));
    }

    #[Test]
    public function an_admin_row_has_a_plain_title_and_the_admins_full_name(): void
    {
        $this->written('ADMIN_IMPERSONATION', $this->person('platform_admin', 'Tola', 'Bello'), $this->at('11:00:00'), 'Admin impersonated store X');

        $event = $this->only($this->activity($this->superAdmin));

        $this->assertSame(['Used as this store', 'Tola Bello', 'person'], [$event['title'], $event['detail'], $event['icon']]);
    }

    #[Test]
    public function a_stock_count_names_who_counted_and_other_changes_collapse_per_person(): void
    {
        $this->pushed('INSERT', 'stock_audits', $this->owner, $this->at('09:00:00'));
        $this->pushed('INSERT', 'customers', $this->owner, $this->at('10:00:00'));
        $this->pushed('UPDATE', 'categories', $this->owner, $this->at('10:01:00'));
        $this->written('STORE_SETTINGS_UPDATED', $this->owner, $this->at('11:00:00'), 'Receipt footer changed');

        $events = $this->events($this->activity($this->superAdmin)->assertOk());

        $this->assertSame([
            ['other', 'Receipt footer changed', 'Ada'],
            ['other', '2 other changes', 'Ada'],
            ['stock_count', 'Stock count, 1 product changed', 'Ada'],
        ], array_map(fn ($e) => [$e['type'], $e['title'], $e['detail']], $events));
    }

    private function realReturn(\App\Models\User $cashier, Carbon $at): void
    {
        $this->pushed('SALE_RETURN', 'returns', $cashier, $at);
        $this->pushed('INSERT', 'return_items', $cashier, $at);
        $this->pushed('INSERT', 'stock_movements', $cashier, $at);
        $this->pushed('UPDATE', 'stock_batches', $cashier, $at);
        $this->pushed('INSERT', 'return_services', $cashier, $at);
        $this->pushed('UPDATE', 'sales', $cashier, $at, ['details' => json_encode(['payment_status' => 'refunded'])]);
        $this->pushed('UPDATE', 'customers', $cashier, $at);
        $this->pushed('INSERT', 'loyalty_transactions', $cashier, $at);
        $this->pushed('UPDATE', 'sales', $cashier, $at, ['details' => json_encode(['amount_paid' => 500])]);
    }

    #[Test]
    public function a_return_and_every_row_it_writes_is_one_return_line(): void
    {
        $chinedu = $this->person('cashier', 'Chinedu', 'Okoro', $this->store);
        $this->sale($chinedu, $this->at('09:00:00'));
        $this->realReturn($chinedu, $this->at('09:30:00'));

        $events = $this->events($this->activity($this->superAdmin)->assertOk());

        $this->assertSame([['return', '1 return', 'Chinedu'], ['sales', '1 sale', 'Chinedu']], array_map(fn ($e) => [$e['type'], $e['title'], $e['detail']], $events));
    }

    #[Test]
    public function another_persons_sale_edit_beside_a_return_stays_an_other_change_and_leaves_the_sales_filter(): void
    {
        $this->pushed('UPDATE', 'sales', $this->person('cashier', 'Bayo', 'Till', $this->store), $this->at('09:00:00'));
        $this->realReturn($this->owner, $this->at('08:00:00'));

        $all = $this->events($this->activity($this->superAdmin)->assertOk());
        $sales = $this->events($this->activity($this->superAdmin, '?kind=sales')->assertOk());

        $this->assertSame([['other', '1 other change', 'Bayo'], ['return', '1 return', 'Ada']], array_map(fn ($e) => [$e['type'], $e['title'], $e['detail']], $all));
        $this->assertSame(['1 return'], array_column($sales, 'title'));
    }

    #[Test]
    public function a_lone_sale_edit_reads_as_one_other_change(): void
    {
        $this->pushed('UPDATE', 'sales', $this->owner, $this->at('09:00:00'));

        $this->assertSame([['other', 'other', '1 other change']], array_map(fn ($e) => [$e['type'], $e['kind'], $e['title']], $this->events($this->activity($this->superAdmin)->assertOk())));
        $this->assertSame([], $this->activity($this->superAdmin, '?kind=sales')->json('days'));
    }

    #[Test]
    public function a_pin_change_reads_as_one_pin_change_and_editing_someone_else_stays_a_staff_change(): void
    {
        $staff = $this->person('cashier', 'Blessing', 'Eze', $this->store);
        $this->pushed('UPDATE', 'users', $this->owner, $this->at('08:00:00'), ['record_id' => $staff->id]);
        $this->pushed('LOGIN', 'users', $staff, $this->at('09:00:00'));
        $this->pushed('UPDATE', 'users', $staff, $this->at('09:10:00'), ['record_id' => $staff->id, 'details' => json_encode(['pin' => 'hash'])]);
        $this->pushed('PIN_CHANGED', 'users', $staff, $this->at('09:10:00'), ['record_id' => $staff->id]);

        $events = $this->events($this->activity($this->superAdmin, '?kind=people')->assertOk());

        $this->assertSame([
            ['PIN changed', 1, 'Blessing'],
            ['Blessing Eze signed in', 1, null],
            ['Staff account changed', 1, 'Ada'],
        ], array_map(fn ($e) => [$e['title'], $e['count'], $e['detail']], $events));
    }

    #[Test]
    public function a_full_page_of_fifty_events_costs_a_bounded_number_of_queries(): void
    {
        $supplier = Supplier::create(['name' => 'Sample Supplier', 'user_id' => $this->owner->id]);
        foreach (range(1, 25) as $i) {
            $cashier = $this->person('cashier', "Cashier{$i}", 'Till', $this->store);
            $this->sale($cashier, $this->at('08:00:00')->addMinutes($i * 2), lines: 2);
            $order = PurchaseOrder::create(['order_number' => "PO-{$i}", 'supplier_id' => $supplier->id, 'ordered_by' => $this->owner->id, 'order_date' => now()]);
            $this->pushed('RECEIVE_PO', 'purchase_orders', $cashier, $this->at('08:01:00')->addMinutes($i * 2), ['record_id' => $order->id, 'details' => json_encode(['total_items' => $i])]);
        }
        $this->actingAs($this->superAdmin);

        DB::enableQueryLog();
        $page = app(StoreActivityFeed::class)->page($this->store, 'all', null, true);
        $queries = count(DB::getQueryLog());
        DB::disableQueryLog();

        $this->assertCount(50, collect($page['days'])->flatMap(fn ($d) => $d['events']));
        $this->assertLessThanOrEqual(8, $queries);
    }
}
