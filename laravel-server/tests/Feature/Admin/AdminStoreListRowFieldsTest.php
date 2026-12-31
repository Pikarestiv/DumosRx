<?php

namespace Tests\Feature\Admin;

use App\Models\DeviceQueueReport;
use App\Models\Product;
use App\Models\StockBatch;
use App\Models\Store;
use App\Models\Subscription;
use App\Models\User;
use App\Services\Admin\StoreStatus\StoreStatusSnapshotWriter;
use App\Services\SubscriptionService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Once;
use Illuminate\Support\Str;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

class AdminStoreListRowFieldsTest extends TestCase
{
    use RefreshDatabase;

    private User $superAdmin;

    protected function setUp(): void
    {
        parent::setUp();
        Carbon::setTestNow(Carbon::parse('2026-12-24 12:00:00', 'UTC'));
        $this->seed(\Database\Seeders\RolesAndPermissionsSeeder::class);
        $this->superAdmin = $this->user('super_admin');
        $this->withoutMiddleware([
            \App\Http\Middleware\CheckAccountStatus::class,
            \App\Http\Middleware\EnsureEmailIsVerified::class,
            \Illuminate\Routing\Middleware\ThrottleRequests::class,
        ]);
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    private function user(string $role, array $attributes = []): User
    {
        return User::create(array_merge([
            'first_name' => 'Ada', 'last_name' => 'Okafor', 'email' => $role.'-'.uniqid().'@dumosrx.com',
            'password' => bcrypt('password'), 'role' => $role,
        ], $attributes));
    }

    private function store(?User $owner = null, array $attributes = []): Store
    {
        return Store::create(array_merge([
            'user_id' => ($owner ?? $this->user('store_owner'))->id, 'name' => 'Store '.uniqid(),
            'device_id' => 'DRX-'.uniqid(), 'currency' => 'NGN', 'last_sync_at' => now()->subHour(),
        ], $attributes));
    }

    private function sale(Store $store, float $amount, Carbon $at, array $over = []): void
    {
        DB::table('sales')->insert(array_merge([
            'id' => (string) Str::uuid(), 'store_id' => $store->id, 'transaction_number' => 'TXN-'.uniqid(),
            'cashier_id' => $store->user_id, 'total_amount' => $amount, 'amount_paid' => $amount,
            'payment_method' => 'cash', 'created_at' => $at, 'updated_at' => $at,
        ], $over));
    }

    private function subscribe(User $owner, bool $trial, string $endDate): void
    {
        Subscription::create([
            'user_id' => $owner->id, 'plan_name' => 'pro', 'license_key' => 'LIC-'.uniqid(), 'status' => 'active',
            'is_trial' => $trial, 'start_date' => now()->subDays(40), 'end_date' => Carbon::parse($endDate),
        ]);
    }

    /** @return array<string, mixed> */
    private function row(Store $store, ?User $as = null): array
    {
        app(StoreStatusSnapshotWriter::class)->refresh($store->fresh());
        $rows = $this->actingAs($as ?? $this->superAdmin)->getJson('/api/v1/admin/stores?search='.urlencode($store->name))->assertOk()->json('data');
        $this->assertCount(1, $rows);

        return $rows[0];
    }

    /** @return list<string> */
    private function found(string $term): array
    {
        return array_column($this->actingAs($this->superAdmin)->getJson('/api/v1/admin/stores?search='.urlencode($term))->assertOk()->json('data'), 'name');
    }

    #[Test]
    public function a_row_carries_the_fields_the_designed_list_shows_and_keeps_the_old_ones(): void
    {
        $owner = $this->user('store_owner', ['phone' => '0803 123 4567']);
        $store = $this->store($owner, ['name' => 'Ada Pharmacy', 'location' => 'Enugu', 'phone' => '0700 000 0000']);
        $this->store($owner);
        $this->store($owner)->delete();
        $this->subscribe($owner, false, '+20 days');
        $product = Product::create(['name' => 'Paracetamol', 'store_id' => $store->id]);
        Product::create(['name' => 'Ibuprofen', 'store_id' => $store->id]);
        StockBatch::create(['product_id' => $product->id, 'store_id' => $store->id, 'batch_number' => 'B1', 'quantity' => 10, 'cost_price' => 250]);
        StockBatch::create(['product_id' => $product->id, 'store_id' => $store->id, 'batch_number' => 'B2', 'quantity' => 4, 'cost_price' => 100])
            ->forceFill(['deleted_at' => now()])->save();
        $removed = Product::create(['name' => 'Discontinued', 'store_id' => $store->id]);
        StockBatch::create(['product_id' => $removed->id, 'store_id' => $store->id, 'batch_number' => 'B3', 'quantity' => 8, 'cost_price' => 900]);
        $removed->delete();
        $this->sale($store, 3000, now()->subDays(2));
        $this->sale($store, 1500, now()->subDays(29));
        $this->sale($store, 9000, now()->subDays(31));
        $this->sale($store, 7000, now()->subDay(), ['deleted_at' => now()]);
        DeviceQueueReport::create([
            'store_id' => $store->id, 'device_id' => 'DRX-Q1', 'queue_depth' => 9,
            'stuck_count' => 4, 'stuck_items' => [], 'reported_at' => now()->subMinutes(5),
        ]);

        $row = $this->row($store);

        $this->assertSame([
            'location' => 'Enugu', 'owner_id' => $owner->id, 'owner_phone' => '0803 123 4567',
            'owner_whatsapp' => '2348031234567', 'owner_has_email' => true, 'owner_store_count' => 2,
            'products_count' => 2, 'sales_30d_count' => 2, 'sales_30d_amount' => '₦4,500', 'stock_at_cost' => '₦2,500',
        ], array_intersect_key($row, array_flip([
            'location', 'owner_id', 'owner_phone', 'owner_whatsapp', 'owner_has_email', 'owner_store_count',
            'products_count', 'sales_30d_count', 'sales_30d_amount', 'stock_at_cost',
        ])));
        $this->assertSame(
            ['key' => 'sync_failing', 'contact_at' => '2026-12-24T11:00:00+00:00', 'last_sale_at' => '2026-12-22T12:00:00+00:00', 'stuck_changes' => 4],
            array_intersect_key($row['operating_status'], array_flip(['key', 'contact_at', 'last_sale_at', 'stuck_changes'])),
        );
        $this->assertSame(['pro', 1, '₦13,500', $store->device_id, $owner->email], [$row['plan'], $row['stores'], $row['revenue'], $row['device_id'], $row['email']]);
    }

    #[Test]
    public function the_owner_phone_falls_back_to_the_store_phone_and_whatsapp_follows_the_store_currency(): void
    {
        $noPhone = $this->user('store_owner', ['phone' => null]);
        $cameroon = $this->store($noPhone, ['name' => 'Divamax Douala', 'currency' => 'XAF', 'phone' => '677 12 34 56']);
        $nowhere = $this->store($this->user('store_owner', ['phone' => '']), ['name' => 'No Phone Store', 'phone' => null]);

        $this->assertSame(['677 12 34 56', '237677123456'], [$this->row($cameroon)['owner_phone'], $this->row($cameroon)['owner_whatsapp']]);
        $this->assertSame([null, null], [$this->row($nowhere)['owner_phone'], $this->row($nowhere)['owner_whatsapp']]);
    }

    #[Test]
    public function money_fields_are_only_sent_to_a_super_admin(): void
    {
        $store = $this->store(null, ['name' => 'Money Store']);
        $this->sale($store, 3000, now()->subDays(2));
        $platformAdmin = $this->user('platform_admin');

        $row = $this->row($store, $platformAdmin);

        $this->assertSame(1, $row['sales_30d_count']);
        foreach (['revenue', 'sales_30d_amount', 'stock_at_cost'] as $field) {
            $this->assertArrayNotHasKey($field, $row);
        }
        $this->assertSame('₦3,000', $this->row($store)['sales_30d_amount']);
    }

    #[Test]
    public function the_plan_cell_matches_the_subscription_resolver(): void
    {
        $cases = [
            'trialing' => [true, '+2 days', '2026-12-26T12:00:00+00:00', null],
            'active' => [false, '+20 days', '2027-01-13T12:00:00+00:00', null],
            'in_grace' => [false, '-12 hours', '2026-12-24T00:00:00+00:00', 0],
            'lapsed' => [false, '-5 days', '2026-12-19T12:00:00+00:00', 5],
        ];

        foreach ($cases as $state => [$trial, $end, $endsAt, $overdue]) {
            $owner = $this->user('store_owner');
            $this->subscribe($owner, $trial, $end);
            $store = $this->store($owner, ['name' => 'Plan '.$state]);

            $this->assertSame($state, app(SubscriptionService::class)->subscriptionState($owner));
            $this->assertSame(
                ['name' => 'pro', 'state' => $state, 'is_trial' => $trial, 'ends_at' => $endsAt, 'overdue_days' => $overdue],
                $this->row($store)['subscription'],
                $state,
            );
        }

        $this->assertSame(
            ['name' => 'free', 'state' => 'none', 'is_trial' => false, 'ends_at' => null, 'overdue_days' => null],
            $this->row($this->store(null, ['name' => 'Plan none']))['subscription'],
        );
    }

    #[Test]
    public function the_plan_cell_reads_the_cached_plan_so_it_agrees_with_the_trial_tab_and_falls_back_live_without_one(): void
    {
        $owner = $this->user('store_owner');
        $this->subscribe($owner, true, '+2 days');
        $store = $this->store($owner, ['name' => 'Cached Trial']);
        app(StoreStatusSnapshotWriter::class)->refresh($store->fresh());
        Carbon::setTestNow(now()->addDays(3));

        $listed = fn (array $query) => $this->actingAs($this->superAdmin)->getJson('/api/v1/admin/stores?'.http_build_query($query))->assertOk()->json('data');

        $this->assertSame(
            ['name' => 'pro', 'state' => 'trialing', 'is_trial' => true, 'ends_at' => '2026-12-26T12:00:00+00:00', 'overdue_days' => null],
            $listed(['tab' => 'trial'])[0]['subscription'],
        );

        DB::table('store_status_snapshots')->where('store_id', $store->id)->delete();
        $this->assertSame(['lapsed', 1], [$listed([])[0]['subscription']['state'], $listed([])[0]['subscription']['overdue_days']]);
    }

    #[Test]
    public function an_export_page_costs_the_same_number_of_queries_for_three_stores_or_thirty(): void
    {
        $queries = function (int $stores): int {
            Store::query()->forceDelete();
            foreach (range(1, $stores) as $i) {
                $owner = $this->user('store_owner', ['registered_by_id' => $this->superAdmin->id]);
                $this->subscribe($owner, $i % 2 === 0, '+10 days');
                app(StoreStatusSnapshotWriter::class)->refresh($this->store($owner));
            }
            Once::flush();
            DB::flushQueryLog();
            DB::enableQueryLog();
            $this->actingAs($this->superAdmin)->getJson('/api/v1/admin/stores/export')->assertOk();
            DB::disableQueryLog();

            return count(DB::getQueryLog());
        };

        $this->assertSame($queries(3), $queries(30));
    }

    #[Test]
    public function a_trial_ending_after_2038_is_still_cached_and_listed(): void
    {
        $owner = $this->user('store_owner');
        $this->subscribe($owner, true, '2206-12-24 12:00:00');
        $store = $this->store($owner, ['name' => 'Typo Trial']);

        $row = $this->row($store);

        $this->assertSame('2206-12-24 12:00:00', DB::table('store_status_snapshots')->where('store_id', $store->id)->value('plan_ends_at'));
        $this->assertSame(['trialing', '2206-12-24T12:00:00+00:00'], [$row['subscription']['state'], $row['subscription']['ends_at']]);
    }

    #[Test]
    public function search_finds_a_store_by_phone_with_or_without_the_country_code(): void
    {
        $this->store($this->user('store_owner', ['phone' => '+234 803 123 4567']), ['name' => 'Lagos Owner Phone']);
        $this->store($this->user('store_owner', ['phone' => null]), ['name' => 'Lagos Store Phone', 'phone' => '0809-999-0001']);
        $this->store($this->user('store_owner', ['phone' => '6 77 12 34 56']), ['name' => 'Douala', 'currency' => 'XAF']);
        $this->store($this->user('store_owner', ['phone' => '0701 111 2222']), ['name' => 'Someone Else']);

        $this->assertSame(['Lagos Owner Phone'], $this->found('08031234567'));
        $this->assertSame(['Lagos Owner Phone'], $this->found('+2348031234567'));
        $this->assertSame(['Lagos Store Phone'], $this->found('+234 809 999 0001'));
        $this->assertSame(['Lagos Store Phone'], $this->found('08099990001'));
        $this->assertSame(['Douala'], $this->found('+237 677 123 456'));
        $this->assertSame(['Douala'], $this->found('677123456'));
        $this->assertSame([], $this->found('+234 805 000 0000'));
        $this->assertSame([], $this->found('+234 000'));

        $this->store(null, ['name' => 'Kiosk 123456']);
        $this->assertSame(['Kiosk 123456'], $this->found('123456'));
    }

    #[Test]
    public function search_finds_a_store_by_town_address_store_id_or_any_till(): void
    {
        $owner = $this->user('store_owner');
        $enugu = $this->store($owner, ['name' => 'First Branch', 'location' => 'Enugu', 'address' => '12 Ogui Road']);
        $other = $this->store(null, ['name' => 'Second Branch', 'location' => 'Kano']);
        DB::table('user_devices')->insert([
            'id' => (string) Str::uuid(), 'user_id' => $owner->id, 'store_id' => $enugu->id,
            'device_id' => 'DRX-SECOND-TILL', 'created_at' => now(), 'updated_at' => now(),
        ]);

        $this->assertSame(['First Branch'], $this->found('enugu'));
        $this->assertSame(['First Branch'], $this->found('Ogui'));
        $this->assertSame(['First Branch'], $this->found('SECOND-TILL'));
        $this->assertSame(['Second Branch'], $this->found($other->id));
        $this->assertSame(['Second Branch'], $this->found($other->device_id));
    }
}
