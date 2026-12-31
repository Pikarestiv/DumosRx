<?php

namespace Tests\Feature\Admin;

use App\Models\DeviceQueueReport;
use App\Models\Sale;
use App\Models\Store;
use App\Models\Storefront;
use App\Models\User;
use App\Models\UserDevice;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

class AdminStorePurgePreviewTest extends TestCase
{
    use RefreshDatabase;

    private User $superAdmin;

    private User $owner;

    private Store $store;

    protected function setUp(): void
    {
        parent::setUp();

        $this->superAdmin = User::create([
            'first_name' => 'Super', 'last_name' => 'Admin',
            'email' => 'super@dumosrx.com', 'password' => bcrypt('password'),
            'role' => 'super_admin',
        ]);
        $this->owner = User::create([
            'first_name' => 'Ifeanyi', 'last_name' => 'Zobia',
            'email' => 'zobia@example.com', 'password' => bcrypt('password'),
            'role' => 'store_owner',
        ]);
        $this->store = Store::create([
            'user_id' => $this->owner->id,
            'name' => 'Zobia Pharmacy',
            'device_id' => 'DRX-ZOBIA-1',
            'status' => 'Active',
            'currency' => 'NGN',
        ]);

        $this->withoutMiddleware([
            \App\Http\Middleware\CheckAccountStatus::class,
            \App\Http\Middleware\EnsureEmailIsVerified::class,
            \Illuminate\Routing\Middleware\ThrottleRequests::class,
        ]);
    }

    #[Test]
    public function the_preview_counts_what_a_purge_would_remove_with_voided_sales_apart()
    {
        $staff = $this->staff('staff@example.com');
        $this->staff('gone@example.com')->delete();
        $this->sale($staff, 2500.50);
        $this->sale($staff, 1000);
        $this->sale($staff, 9999)->delete();
        $this->product('Paracetamol');
        $this->product('Amoxil');
        DB::table('products')->where('name', 'Amoxil')->update(['deleted_at' => now()]);
        $this->customer();
        Storefront::create(['user_id' => $this->owner->id, 'slug' => 'zobia', 'name' => 'Zobia', 'primary_store_id' => $this->store->id]);

        $response = $this->actingAs($this->superAdmin)->getJson($this->previewUrl());

        $response->assertOk()->assertExactJson([
            'store_id' => $this->store->id,
            'store_name' => 'Zobia Pharmacy',
            'sales_count' => 2,
            'voided_sales_count' => 1,
            'sales_amount' => '₦3,501',
            'products_count' => 2,
            'customers_count' => 1,
            'sign_ins_count' => 3,
            'owner_deleted_too' => true,
            'owner_other_stores_count' => 0,
            'online_store_removed' => true,
            'unsent_changes' => [],
            'blocked_reason' => null,
        ]);
    }

    #[Test]
    public function the_preview_names_the_refusal_for_a_store_the_purge_would_refuse()
    {
        $agent = User::create([
            'first_name' => 'Field', 'last_name' => 'Agent', 'email' => 'agent@dumosrx.com',
            'password' => bcrypt('password'), 'role' => 'agent',
        ]);
        $agentStore = Store::create(['user_id' => $agent->id, 'name' => 'Agent Demo', 'device_id' => 'DRX-AGENT', 'status' => 'Active']);
        $ownStore = Store::create(['user_id' => $this->superAdmin->id, 'name' => 'My Own', 'device_id' => 'DRX-OWN', 'status' => 'Active']);

        $this->actingAs($this->superAdmin)->getJson('/api/v1/admin/stores/'.$agentStore->id.'/purge-preview')
            ->assertOk()
            ->assertJsonPath('blocked_reason', 'This store is owned by a platform account (agent). Reassign the store to a shop owner before deleting it.');
        $this->actingAs($this->superAdmin)->getJson('/api/v1/admin/stores/'.$ownStore->id.'/purge-preview')
            ->assertOk()
            ->assertJsonPath('blocked_reason', 'You cannot permanently delete a store owned by your own account.');
        $this->actingAs($this->superAdmin)
            ->deleteJson('/api/v1/admin/stores/'.$agentStore->id.'/purge', ['confirmation' => 'Agent Demo'])
            ->assertStatus(422);
    }

    #[Test]
    public function an_owner_with_another_store_keeps_their_account_and_online_store()
    {
        Store::create(['user_id' => $this->owner->id, 'name' => 'Zobia Nnewi', 'device_id' => 'DRX-ZOBIA-2', 'status' => 'Active']);
        Storefront::create(['user_id' => $this->owner->id, 'slug' => 'zobia', 'name' => 'Zobia', 'primary_store_id' => $this->store->id]);
        $this->staff('staff@example.com');

        $response = $this->actingAs($this->superAdmin)->getJson($this->previewUrl());

        $response->assertOk()
            ->assertJsonPath('owner_deleted_too', false)
            ->assertJsonPath('owner_other_stores_count', 1)
            ->assertJsonPath('online_store_removed', false)
            ->assertJsonPath('sign_ins_count', 1);
    }

    #[Test]
    public function an_archived_other_store_still_keeps_the_owner_because_purge_counts_it()
    {
        $other = Store::create(['user_id' => $this->owner->id, 'name' => 'Old branch', 'device_id' => 'DRX-OLD', 'status' => 'Active']);
        $other->delete();

        $this->actingAs($this->superAdmin)->getJson($this->previewUrl())
            ->assertOk()
            ->assertJsonPath('owner_deleted_too', false)
            ->assertJsonPath('owner_other_stores_count', 1);
    }

    #[Test]
    public function unsent_changes_come_from_each_devices_last_queue_report_with_its_label()
    {
        UserDevice::create(['user_id' => $this->owner->id, 'store_id' => $this->store->id, 'device_id' => 'DRX-MAIN', 'device_label' => 'Chrome on Windows']);
        DB::table('device_nicknames')->insert([
            'id' => (string) Str::uuid(), 'store_id' => $this->store->id, 'device_id' => 'DRX-MAIN',
            'nickname' => 'Main till', 'created_at' => now(), 'updated_at' => now(),
        ]);
        $this->queueReport('DRX-MAIN', 214, '2026-12-24 09:12:00');
        $this->queueReport('DRX-EMPTY', 0, '2026-12-24 10:00:00');
        $this->queueReport('DRX-NOLABEL', 3, '2026-12-23 08:00:00');

        $response = $this->actingAs($this->superAdmin)->getJson($this->previewUrl());

        $response->assertOk();
        $this->assertSame([
            ['device_id' => 'DRX-MAIN', 'device_label' => 'Main till', 'changes' => 214, 'reported_at' => '2026-12-24T09:12:00+00:00'],
            ['device_id' => 'DRX-NOLABEL', 'device_label' => null, 'changes' => 3, 'reported_at' => '2026-12-23T08:00:00+00:00'],
        ], $response->json('unsent_changes'));
    }

    #[Test]
    public function the_preview_writes_nothing()
    {
        $staff = $this->staff('staff@example.com');
        $this->sale($staff, 500);
        $logsBefore = DB::table('activity_logs')->count();

        $this->actingAs($this->superAdmin)->getJson($this->previewUrl())->assertOk();

        $this->assertDatabaseHas('stores', ['id' => $this->store->id, 'deleted_at' => null]);
        $this->assertSame(1, DB::table('sales')->count());
        $this->assertSame(1, User::where('id', $staff->id)->count());
        $this->assertSame($logsBefore, DB::table('activity_logs')->count());
    }

    #[Test]
    public function an_archived_store_can_be_previewed_and_an_unknown_one_404s()
    {
        $this->store->delete();

        $this->actingAs($this->superAdmin)->getJson($this->previewUrl())
            ->assertOk()
            ->assertJsonPath('store_name', 'Zobia Pharmacy');

        $this->actingAs($this->superAdmin)->getJson('/api/v1/admin/stores/no-such-store/purge-preview')
            ->assertNotFound();
    }

    #[Test]
    public function the_preview_is_closed_to_everyone_but_super_admin()
    {
        $platformAdmin = User::create([
            'first_name' => 'Platform', 'last_name' => 'Admin',
            'email' => 'platform@dumosrx.com', 'password' => bcrypt('password'),
            'role' => 'platform_admin',
        ]);

        $this->actingAs($platformAdmin)->getJson($this->previewUrl())->assertForbidden();
        $this->actingAs($this->owner)->getJson($this->previewUrl())->assertForbidden();
    }

    #[Test]
    public function the_preview_needs_a_signed_in_caller()
    {
        $this->getJson($this->previewUrl())->assertUnauthorized();
    }

    private function previewUrl(): string
    {
        return '/api/v1/admin/stores/'.$this->store->id.'/purge-preview';
    }

    private function staff(string $email): User
    {
        return User::create([
            'first_name' => 'Sales', 'last_name' => 'Staff', 'email' => $email,
            'password' => bcrypt('password'), 'role' => 'sales_staff', 'store_id' => $this->store->id,
        ]);
    }

    private function sale(User $cashier, float $total): Sale
    {
        $sale = Sale::create([
            'transaction_number' => 'TXN-'.uniqid(),
            'cashier_id' => $cashier->id,
            'subtotal' => $total,
            'total_amount' => $total,
            'payment_method' => 'cash',
            'payment_status' => 'completed',
            'amount_paid' => $total,
        ]);
        DB::table('sales')->where('id', $sale->id)->update(['store_id' => $this->store->id]);

        return $sale;
    }

    private function product(string $name): void
    {
        DB::table('products')->insert([
            'id' => (string) Str::uuid(), 'store_id' => $this->store->id, 'name' => $name,
            'selling_price' => 100, 'created_at' => now(), 'updated_at' => now(),
        ]);
    }

    private function customer(): void
    {
        DB::table('customers')->insert([
            'id' => (string) Str::uuid(), 'first_name' => 'Walk', 'last_name' => 'In',
            'store_id' => $this->store->id, 'created_at' => now(), 'updated_at' => now(),
        ]);
    }

    private function queueReport(string $deviceId, int $depth, string $reportedAt): void
    {
        DeviceQueueReport::create([
            'store_id' => $this->store->id, 'device_id' => $deviceId, 'queue_depth' => $depth,
            'stuck_count' => 0, 'stuck_items' => [], 'reported_at' => $reportedAt,
        ]);
    }
}
