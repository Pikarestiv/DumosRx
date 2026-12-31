<?php

namespace Tests\Feature\Admin;

use App\Models\Store;
use App\Models\StoreStatusSnapshot;
use App\Models\User;
use Illuminate\Console\Scheduling\Schedule;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

class RefreshStoreStatusCommandTest extends TestCase
{
    use RefreshDatabase;

    private User $owner;

    protected function setUp(): void
    {
        parent::setUp();
        Carbon::setTestNow(Carbon::parse('2026-12-24 12:00:00', 'UTC'));
        $this->owner = User::create([
            'first_name' => 'Owner', 'last_name' => 'Test', 'email' => 'owner-'.uniqid().'@dumosrx.com',
            'password' => bcrypt('password'), 'role' => 'store_owner',
        ]);
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    /** @return list<Store> */
    private function stores(int $count): array
    {
        $stores = [];

        for ($i = 0; $i < $count; $i++) {
            $stores[] = Store::create([
                'user_id' => $this->owner->id, 'name' => 'Store '.$i, 'device_id' => 'DRX-'.uniqid(),
                'currency' => 'NGN', 'last_sync_at' => now()->subHour(),
            ]);
        }

        StoreStatusSnapshot::query()->delete();

        return $stores;
    }

    #[Test]
    public function it_writes_one_row_per_store_including_archived_ones_in_chunks(): void
    {
        config(['store_status.refresh_chunk' => 2]);
        $stores = $this->stores(5);
        $stores[4]->delete();

        $this->artisan('stores:refresh-status')
            ->expectsOutputToContain('Refreshed 5 store(s), 0 failed.')
            ->assertSuccessful();

        $this->assertEqualsCanonicalizing(array_map(fn (Store $s) => $s->id, $stores), StoreStatusSnapshot::pluck('store_id')->all());

        $this->artisan('stores:refresh-status')->assertSuccessful();
        $this->assertSame(5, StoreStatusSnapshot::count());
    }

    #[Test]
    public function the_store_option_scopes_the_run(): void
    {
        [$target, $other] = $this->stores(2);

        $this->artisan('stores:refresh-status', ['--store' => $target->id])
            ->expectsOutputToContain('Refreshed 1 store(s), 0 failed.')
            ->assertSuccessful();

        $this->assertSame([$target->id], StoreStatusSnapshot::pluck('store_id')->all());
        $this->assertNull(StoreStatusSnapshot::find($other->id));
    }

    #[Test]
    public function a_dry_run_prints_the_counts_and_writes_nothing(): void
    {
        $this->stores(3);

        $this->artisan('stores:refresh-status', ['--dry-run' => true])
            ->expectsOutputToContain('Dry run: 3 store(s), 0 failed. setting_up: 3')
            ->assertSuccessful();

        $this->assertSame(0, StoreStatusSnapshot::count());
    }

    #[Test]
    public function one_failing_store_is_reported_and_the_rest_are_still_written(): void
    {
        [$first, $broken, $last] = $this->stores(3);
        $broken->forceFill(['timezone' => 'Mars/Olympus'])->save();
        DB::table('sales')->insert([
            'id' => (string) Str::uuid(), 'store_id' => $broken->id, 'transaction_number' => 'TXN-1',
            'cashier_id' => $this->owner->id, 'total_amount' => 1000, 'amount_paid' => 1000,
            'payment_method' => 'cash', 'created_at' => now()->subDays(5), 'updated_at' => now()->subDays(5),
        ]);

        $this->artisan('stores:refresh-status')
            ->expectsOutputToContain('Refreshed 2 store(s), 1 failed.')
            ->assertFailed();

        $this->assertEqualsCanonicalizing([$first->id, $last->id], StoreStatusSnapshot::pluck('store_id')->all());
    }

    #[Test]
    public function the_stale_option_skips_stores_a_push_refreshed_recently(): void
    {
        [$fresh, $stale, $missing] = $this->stores(3);
        StoreStatusSnapshot::create(['store_id' => $fresh->id, 'operating_status' => 'quiet', 'sync_level' => 'agrees', 'needs_rank' => 2, 'computed_at' => now()->subMinutes(20)]);
        StoreStatusSnapshot::create(['store_id' => $stale->id, 'operating_status' => 'quiet', 'sync_level' => 'agrees', 'needs_rank' => 2, 'computed_at' => now()->subMinutes(56)]);

        $this->artisan('stores:refresh-status', ['--stale-minutes' => 55])
            ->expectsOutputToContain('Refreshed 2 store(s), 0 failed.')
            ->assertSuccessful();

        $this->assertSame('quiet', StoreStatusSnapshot::find($fresh->id)?->operating_status);
        $this->assertSame('setting_up', StoreStatusSnapshot::find($stale->id)?->operating_status);
        $this->assertSame('setting_up', StoreStatusSnapshot::find($missing->id)?->operating_status);
    }

    #[Test]
    public function it_runs_every_hour_without_overlapping_and_skips_recently_refreshed_stores(): void
    {
        $event = collect(app(Schedule::class)->events())
            ->first(fn ($event) => str_contains((string) $event->command, 'stores:refresh-status'));

        $this->assertNotNull($event);
        $this->assertStringContainsString('--stale-minutes=55', (string) $event->command);
        $this->assertSame(['0 * * * *', true, 50], [$event->expression, $event->withoutOverlapping, $event->expiresAt]);
    }
}
