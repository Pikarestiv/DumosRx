<?php

namespace Tests\Feature;

use App\Models\PermissionGroup;
use App\Models\Sale;
use App\Models\Store;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

class DashboardBranchesTodayTest extends TestCase
{
    use RefreshDatabase;

    private User $owner;

    private Store $lagos;

    private Store $london;

    protected function setUp(): void
    {
        parent::setUp();

        $this->owner = $this->makeUser('store_owner');
        $this->lagos = $this->makeStore($this->owner, 'Lagos Branch', 'NGN', 'Africa/Lagos');
        $this->london = $this->makeStore($this->owner, 'London Branch', 'GBP', 'Europe/London');

        $this->withoutMiddleware([
            \App\Http\Middleware\CheckAccountStatus::class,
            \App\Http\Middleware\CheckSubscription::class,
            \App\Http\Middleware\EnsureEmailIsVerified::class,
            \Illuminate\Routing\Middleware\ThrottleRequests::class,
        ]);
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    private function makeUser(string $role, ?Store $store = null, ?array $groupPermissions = null): User
    {
        $group = $groupPermissions === null ? null : PermissionGroup::create([
            'store_id' => $store?->id, 'name' => 'Group '.Str::random(4),
            'based_on_role' => $role, 'is_default' => false, 'permissions' => $groupPermissions,
        ]);

        return User::create([
            'first_name' => ucfirst($role), 'last_name' => 'User', 'email' => Str::random(8).'@example.com',
            'password' => bcrypt('password'), 'role' => $role, 'store_id' => $store?->id,
            'permission_group_id' => $group?->id,
        ]);
    }

    private function makeStore(User $owner, string $name, string $currency, string $timezone): Store
    {
        return Store::create([
            'user_id' => $owner->id, 'name' => $name, 'currency' => $currency,
            'timezone' => $timezone, 'device_id' => 'DEV-'.Str::random(6),
        ]);
    }

    private function sale(Store $store, float $total, string $utcInstant, bool $voided = false): Sale
    {
        $sale = Sale::create([
            'cashier_id' => $this->owner->id,
            'subtotal' => $total, 'total_amount' => $total, 'amount_paid' => $total,
            'payment_method' => 'cash', 'payment_status' => 'completed',
            'transaction_date' => Carbon::parse($utcInstant, 'UTC'),
        ]);
        $sale->store_id = $store->id;
        $sale->save();
        if ($voided) {
            $sale->delete();
        }

        return $sale;
    }

    private function fetch(User $user)
    {
        return $this->withHeader('Authorization', 'Bearer '.$user->createToken('t')->plainTextToken)
            ->getJson('/api/v1/dashboard/branches-today');
    }

    private function branch($response, Store $store): array
    {
        return collect($response->json('branches'))->firstWhere('store_id', $store->id);
    }

    #[Test]
    public function it_counts_each_branch_by_its_own_local_day_near_midnight(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-12-29 23:30:00', 'UTC'));

        $this->sale($this->lagos, 1000, '2026-12-29 22:59:00');
        $this->sale($this->lagos, 700, '2026-12-29 23:10:00');
        $this->sale($this->london, 40, '2026-12-29 00:05:00');
        $this->sale($this->london, 25, '2026-12-28 23:55:00');

        $response = $this->fetch($this->owner)->assertOk();

        $this->assertSame(1, $this->branch($response, $this->lagos)['sales_count']);
        $this->assertEquals(700, $this->branch($response, $this->lagos)['gross_sales']);
        $this->assertSame(1, $this->branch($response, $this->london)['sales_count']);
        $this->assertEquals(40, $this->branch($response, $this->london)['gross_sales']);
    }

    #[Test]
    public function gross_sales_matches_daily_close_including_refunded_and_pending_but_not_voided(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-12-29 12:00:00', 'UTC'));

        $amounts = [1250.50, 300.25, 99.99];
        foreach ($amounts as $amount) {
            $this->sale($this->lagos, $amount, '2026-12-29 09:00:00');
        }
        $this->sale($this->lagos, 500, '2026-12-29 10:00:00')->forceFill(['payment_status' => 'refunded'])->save();
        $this->sale($this->lagos, 200, '2026-12-29 10:30:00')->forceFill(['payment_status' => 'pending'])->save();
        $this->sale($this->lagos, 9999, '2026-12-29 11:00:00', voided: true);

        $row = $this->branch($this->fetch($this->owner)->assertOk(), $this->lagos);

        $this->assertSame(5, $row['sales_count']);
        $this->assertEqualsWithDelta(2350.74, $row['gross_sales'], 0.001);
    }

    #[Test]
    public function it_returns_each_branch_currency_and_an_iso_utc_last_sync(): void
    {
        $this->lagos->forceFill(['last_sync_at' => Carbon::parse('2026-12-29 13:41:07', 'UTC')])->save();

        $response = $this->fetch($this->owner)->assertOk();

        $this->assertSame('NGN', $this->branch($response, $this->lagos)['currency']);
        $this->assertSame('GBP', $this->branch($response, $this->london)['currency']);
        $this->assertSame('2026-12-29T13:41:07Z', $this->branch($response, $this->lagos)['last_sync_at']);
        $this->assertNull($this->branch($response, $this->london)['last_sync_at']);
        $this->assertSame(2, $response->json('total_branches'));
        $this->assertSame(['Lagos Branch', 'London Branch'], collect($response->json('branches'))->pluck('name')->all());
    }

    #[Test]
    public function another_accounts_branches_never_appear(): void
    {
        $stranger = $this->makeUser('store_owner');
        $foreign = $this->makeStore($stranger, 'Rival Shop', 'NGN', 'Africa/Lagos');
        $this->sale($foreign, 5000, now()->toDateTimeString());

        $ids = collect($this->fetch($this->owner)->assertOk()->json('branches'))->pluck('store_id')->all();

        $this->assertEqualsCanonicalizing([$this->lagos->id, $this->london->id], $ids);
        $this->assertNotContains($foreign->id, $ids);
    }

    #[Test]
    public function a_deleted_branch_is_left_out(): void
    {
        $this->london->delete();

        $response = $this->fetch($this->owner)->assertOk();

        $this->assertSame([$this->lagos->id], collect($response->json('branches'))->pluck('store_id')->all());
        $this->assertSame(1, $response->json('total_branches'));
    }

    #[Test]
    public function staff_with_view_reports_see_only_their_own_branch(): void
    {
        $manager = $this->makeUser('manager', $this->lagos, ['view_reports', 'process_sales']);

        $response = $this->fetch($manager)->assertOk();

        $this->assertSame([$this->lagos->id], collect($response->json('branches'))->pluck('store_id')->all());
    }

    #[Test]
    public function a_cashier_without_view_reports_is_forbidden(): void
    {
        $cashier = $this->makeUser('sales_staff', $this->lagos, ['process_sales']);

        $this->fetch($cashier)->assertForbidden()->assertJsonMissingPath('branches');
    }

    #[Test]
    public function a_cashier_with_no_group_and_no_role_grant_is_forbidden(): void
    {
        $this->fetch($this->makeUser('sales_staff', $this->london))->assertForbidden();
    }

    #[Test]
    public function an_unauthenticated_caller_is_rejected(): void
    {
        $this->getJson('/api/v1/dashboard/branches-today')->assertUnauthorized();
    }

    #[Test]
    public function the_list_is_capped_but_the_count_is_real(): void
    {
        foreach (range(1, 50) as $i) {
            $this->makeStore($this->owner, sprintf('Branch %02d', $i), 'NGN', 'Africa/Lagos');
        }

        $response = $this->fetch($this->owner)->assertOk();

        $this->assertCount(50, $response->json('branches'));
        $this->assertSame(52, $response->json('total_branches'));
    }

    #[Test]
    public function sales_are_read_in_one_grouped_query_whatever_the_branch_count(): void
    {
        foreach (range(1, 8) as $i) {
            $this->sale($this->makeStore($this->owner, "Extra {$i}", 'NGN', 'Africa/Lagos'), 10, now()->toDateTimeString());
        }
        $token = $this->owner->createToken('t')->plainTextToken;

        \Illuminate\Support\Facades\DB::enableQueryLog();
        $this->withHeader('Authorization', 'Bearer '.$token)->getJson('/api/v1/dashboard/branches-today')->assertOk();
        $salesQueries = collect(\Illuminate\Support\Facades\DB::getQueryLog())
            ->filter(fn ($q) => str_contains($q['query'], '"sales"'));

        $this->assertCount(1, $salesQueries);
    }
}
