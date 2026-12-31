<?php

namespace Tests\Feature\Admin;

use App\Models\Sale;
use App\Models\Store;
use App\Models\Storefront;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

class AdminStorePurgePreviewParityTest extends TestCase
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
            'user_id' => $this->owner->id, 'name' => 'Zobia Pharmacy',
            'device_id' => 'DRX-ZOBIA-1', 'status' => 'Active', 'currency' => 'NGN',
        ]);

        $this->withoutMiddleware([
            \App\Http\Middleware\CheckAccountStatus::class,
            \App\Http\Middleware\EnsureEmailIsVerified::class,
            \Illuminate\Routing\Middleware\ThrottleRequests::class,
        ]);
    }

    #[Test]
    public function the_preview_counts_every_row_the_purge_then_removes_including_soft_deleted_ones()
    {
        $staff = $this->staff('staff@example.com');
        $this->staff('gone@example.com')->delete();
        $this->sale($staff, 1000, $this->store->id);
        $this->sale($staff, 400, $this->store->id)->delete();
        $this->sale($staff, 250, null);
        $this->sale($this->owner, 90, null)->delete();
        foreach (['Paracetamol', 'Amoxil'] as $name) {
            $this->row('products', ['name' => $name, 'selling_price' => 100]);
        }
        DB::table('products')->where('name', 'Amoxil')->update(['deleted_at' => now()]);
        $this->row('customers', ['first_name' => 'Walk', 'last_name' => 'In']);
        $this->row('customers', ['first_name' => 'Old', 'last_name' => 'Client', 'deleted_at' => now()]);
        Storefront::create(['user_id' => $this->owner->id, 'slug' => 'zobia', 'name' => 'Zobia', 'primary_store_id' => $this->store->id])->delete();

        $preview = $this->actingAs($this->superAdmin)->getJson('/api/v1/admin/stores/'.$this->store->id.'/purge-preview')->assertOk()->json();
        $removed = $this->actingAs($this->superAdmin)
            ->deleteJson('/api/v1/admin/stores/'.$this->store->id.'/purge', ['confirmation' => 'Zobia Pharmacy'])
            ->assertOk()->json('removed');

        $this->assertSame([2, 2], [$preview['sales_count'], $preview['voided_sales_count']]);
        $this->assertSame($removed['sales'], $preview['sales_count'] + $preview['voided_sales_count']);
        $this->assertSame([2, $removed['products']], [$preview['products_count'], $preview['products_count']]);
        $this->assertSame([2, $removed['customers']], [$preview['customers_count'], $preview['customers_count']]);
        $this->assertSame([3, $removed['users']], [$preview['sign_ins_count'], $preview['sign_ins_count']]);
        $this->assertTrue($preview['online_store_removed']);
        $this->assertSame(1, $removed['storefronts']);
    }

    private function staff(string $email): User
    {
        return User::create([
            'first_name' => 'Sales', 'last_name' => 'Staff', 'email' => $email,
            'password' => bcrypt('password'), 'role' => 'sales_staff', 'store_id' => $this->store->id,
        ]);
    }

    private function sale(User $cashier, float $total, ?string $storeId): Sale
    {
        $sale = Sale::create([
            'transaction_number' => 'TXN-'.uniqid(), 'cashier_id' => $cashier->id, 'subtotal' => $total,
            'total_amount' => $total, 'payment_method' => 'cash', 'payment_status' => 'completed', 'amount_paid' => $total,
        ]);
        DB::table('sales')->where('id', $sale->id)->update(['store_id' => $storeId]);

        return $sale;
    }

    /** @param  array<string, mixed>  $values */
    private function row(string $table, array $values): void
    {
        DB::table($table)->insert([
            'id' => (string) Str::uuid(), 'store_id' => $this->store->id,
            'created_at' => now(), 'updated_at' => now(), ...$values,
        ]);
    }
}
