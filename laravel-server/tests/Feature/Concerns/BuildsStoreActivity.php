<?php

namespace Tests\Feature\Concerns;

use App\Models\ActivityLog;
use App\Models\Sale;
use App\Models\Store;
use App\Models\User;
use App\Services\Admin\AdminRoleService;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;

trait BuildsStoreActivity
{
    protected User $superAdmin;

    protected User $owner;

    protected Store $store;

    protected function setUpStoreActivity(string $timezone = 'UTC'): void
    {
        Carbon::setTestNow(Carbon::parse('2026-12-24 12:00:00', 'UTC'));
        $this->withoutMiddleware([
            \App\Http\Middleware\CheckAccountStatus::class,
            \App\Http\Middleware\EnsureEmailIsVerified::class,
            \Illuminate\Routing\Middleware\ThrottleRequests::class,
        ]);
        $this->seed(\Database\Seeders\RolesAndPermissionsSeeder::class);

        $this->superAdmin = $this->person('super_admin', 'Super', 'Admin');
        $this->owner = $this->person('store_owner', 'Ada', 'Owner');
        $this->store = $this->storeFor($this->owner, $timezone);
    }

    protected function person(string $role, string $first, string $last = 'Tester', ?Store $store = null): User
    {
        return User::create([
            'first_name' => $first, 'last_name' => $last, 'email' => Str::lower($first).'-'.uniqid().'@dumosrx.com',
            'password' => bcrypt('password'), 'role' => $role, 'store_id' => $store?->id,
        ]);
    }

    protected function storeFor(User $owner, string $timezone = 'UTC'): Store
    {
        return Store::create([
            'user_id' => $owner->id, 'name' => 'Activity Store '.uniqid(), 'device_id' => 'DRX-'.uniqid(),
            'currency' => 'NGN', 'timezone' => $timezone,
        ]);
    }

    protected function adminWith(array $permissions): User
    {
        $role = app(AdminRoleService::class)->createRole('Viewer '.uniqid(), $permissions, $this->superAdmin->id);

        return $this->person(is_array($role) ? ($role['slug'] ?? '') : $role->slug, 'Viewer');
    }

    protected function pushed(string $action, ?string $table, User $by, Carbon $at, array $extra = []): ActivityLog
    {
        return ActivityLog::forceCreate([
            'user_id' => $by->id,
            'store_id' => ($extra['store'] ?? $this->store)->id,
            'action' => $action,
            'description' => 'Action: '.$action.' on '.($table ?? 'unknown'),
            'properties' => [
                'client_id' => (string) Str::uuid(),
                'table_name' => $table,
                'record_id' => $extra['record_id'] ?? (string) Str::uuid(),
                'details' => $extra['details'] ?? null,
            ],
            'correlation_id' => $extra['correlation_id'] ?? null,
            'occurrence_count' => $extra['occurrence_count'] ?? 1,
            'created_at' => $at,
            'updated_at' => $at,
        ]);
    }

    protected function written(string $action, User $by, Carbon $at, ?string $description = null): ActivityLog
    {
        return ActivityLog::forceCreate([
            'user_id' => $by->id, 'store_id' => $this->store->id, 'action' => $action,
            'description' => $description ?? $action, 'created_at' => $at, 'updated_at' => $at,
        ]);
    }

    protected function sale(User $cashier, Carbon $at, float $total = 1000, bool $correlated = true, int $lines = 3): Sale
    {
        $sale = Sale::create([
            'transaction_number' => 'TXN-'.uniqid(), 'cashier_id' => $cashier->id, 'store_id' => $this->store->id,
            'subtotal' => $total, 'total_amount' => $total, 'payment_method' => 'cash',
            'payment_status' => 'paid', 'amount_paid' => $total,
        ]);
        $link = ['correlation_id' => $correlated ? $sale->id : null];

        $this->pushed('INSERT', 'sales', $cashier, $at, $link + ['record_id' => $sale->id]);
        foreach (range(1, $lines) as $_) {
            $this->pushed('INSERT', 'sale_items', $cashier, $at, $link);
            $this->pushed('INSERT', 'sale_item_batches', $cashier, $at, $link);
            $this->pushed('INSERT', 'stock_movements', $cashier, $at, $link);
            $this->pushed('UPDATE', 'stock_batches', $cashier, $at, $link);
        }
        if ($correlated) {
            $this->pushed('UPDATE', 'customers', $cashier, $at, $link);
            $this->pushed('INSERT', 'loyalty_transactions', $cashier, $at, $link);
        }

        return $sale;
    }

    protected function activity(User $viewer, string $query = ''): \Illuminate\Testing\TestResponse
    {
        return $this->actingAs($viewer)->getJson("/api/v1/admin/stores/{$this->store->id}/activity{$query}");
    }

    protected function events($response): array
    {
        return collect($response->json('days'))->flatMap(fn ($day) => $day['events'])->all();
    }
}
