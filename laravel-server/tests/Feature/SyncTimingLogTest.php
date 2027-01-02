<?php

namespace Tests\Feature;

use App\Models\Store;
use App\Models\SystemConfig;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Log;
use Tests\TestCase;

class SyncTimingLogTest extends TestCase
{
    use RefreshDatabase;

    private User $owner;

    private Store $store;

    protected function setUp(): void
    {
        parent::setUp();

        $this->owner = User::create([
            'first_name' => 'Owner', 'last_name' => 'User', 'email' => 'owner@dumosrx.com',
            'password' => bcrypt('password'), 'role' => 'admin',
        ]);
        $this->store = Store::create([
            'user_id' => $this->owner->id, 'name' => 'Phones', 'slug' => 'phones', 'device_id' => 'WEB-PHONES',
        ]);
        $this->owner->update(['store_id' => $this->store->id]);
        SystemConfig::setVal('subscription_plans', [
            'tiers' => ['free' => ['features' => ['cloud_sync' => true], 'limits' => ['stores' => -1]]],
        ]);
    }

    private array $logged = [];

    private array $levels = [];

    private function captureTimings(): void
    {
        foreach (['info', 'warning'] as $level) {
            Log::shouldReceive($level)->andReturnUsing(function ($message, $context = []) use ($level) {
                if ($message === 'sync.timing') {
                    $this->logged[] = $context;
                    $this->levels[] = $level;
                }
            });
        }
        Log::shouldReceive('error', 'debug', 'notice')->andReturnNull();
    }

    public function test_a_failing_sync_request_logs_its_status_device_store_and_duration_without_any_payload(): void
    {
        $this->captureTimings();

        $this->actingAs($this->owner)
            ->postJson('/api/v1/app/sync/push', ['changes' => 'not-a-list', 'secret_marker' => 'SALE-PAYLOAD-123'], [
                'X-Device-Id' => 'DRX-TEST1',
                'X-Store-Id' => $this->store->id,
                'X-App-Version' => '0.0.43',
            ])
            ->assertStatus(422);

        $this->assertCount(1, $this->logged);
        $this->assertSame(['warning'], $this->levels);
        $entry = $this->logged[0];
        $this->assertSame('push', $entry['operation']);
        $this->assertSame(422, $entry['status']);
        $this->assertSame('DRX-TEST1', $entry['device_id']);
        $this->assertSame($this->store->id, $entry['store_id']);
        $this->assertSame('0.0.43', $entry['app_version']);
        $this->assertIsInt($entry['duration_ms']);
        $this->assertStringNotContainsString('SALE-PAYLOAD-123', json_encode($entry));
    }

    public function test_a_pull_that_is_logged_reports_rows_and_time_per_table(): void
    {
        config(['dumos.sync_timing_sample_one_in' => 1]);
        $this->captureTimings();

        $this->actingAs($this->owner)
            ->postJson('/api/v1/app/sync/pull', ['last_synced' => []], ['X-Device-Id' => 'DRX-TEST1'])
            ->assertOk();

        $this->assertCount(1, $this->logged);
        $this->assertSame(['info'], $this->levels);
        $entry = $this->logged[0];
        $this->assertSame('pull', $entry['operation']);
        $this->assertArrayHasKey('products', $entry['tables']);
        $this->assertSame(['ms', 'rows'], array_keys($entry['tables']['products']));
        $this->assertSame(array_sum(array_column($entry['tables'], 'rows')), $entry['rows']);
    }

    public function test_a_slow_successful_request_is_logged_at_warning(): void
    {
        config(['dumos.sync_timing_slow_ms' => 0, 'dumos.sync_timing_sample_one_in' => 0]);
        $this->captureTimings();

        $this->actingAs($this->owner)->postJson('/api/v1/app/sync/pull', ['last_synced' => []])->assertOk();

        $this->assertSame(['warning'], $this->levels);
    }

    public function test_a_fast_successful_request_is_not_logged_when_sampling_is_off(): void
    {
        config(['dumos.sync_timing_sample_one_in' => 0]);
        $this->captureTimings();

        $this->actingAs($this->owner)->postJson('/api/v1/app/sync/pull', ['last_synced' => []])->assertOk();

        $this->assertSame([], $this->logged);
    }
}
