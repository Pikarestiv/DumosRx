<?php

namespace Tests\Concurrency;

use App\Models\InventoryUnit;
use App\Models\OnlineOrder;
use App\Models\OnlineOrderItem;
use App\Models\PermissionGroup;
use App\Models\Product;
use App\Models\StockBatch;
use App\Models\StockMovement;
use App\Models\Store;
use App\Models\SystemConfig;
use App\Models\User;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use RuntimeException;
use Tests\TestCase;

abstract class MysqlConcurrencyTestCase extends TestCase
{
    protected const ITERATIONS = 100;

    private static bool $migrated = false;

    /** @var list<array{process: resource, pipes: array}> */
    private static array $workers = [];

    private static string $isolation = '';

    protected User $owner;

    protected User $cashier;

    protected User $manager;

    protected Store $store;

    protected Product $phone;

    protected StockBatch $batch;

    private array $metricsBefore = [];

    private float $maxStartSkewMs = 0;

    protected function setUp(): void
    {
        parent::setUp();
        if (getenv('DUMOS_MYSQL_CONCURRENCY') !== '1') {
            $this->markTestSkipped('Set DUMOS_MYSQL_CONCURRENCY=1 to run against the scratch MySQL database '.ScratchDatabase::NAME.'.');
        }
        if (! self::$migrated) {
            ScratchDatabase::create();
        }
        ScratchDatabase::use();
        if (! self::$migrated) {
            Artisan::call('migrate', ['--database' => ScratchDatabase::CONNECTION, '--force' => true]);
            $myisam = DB::table('information_schema.tables')->where('table_schema', ScratchDatabase::NAME)->where('engine', '!=', 'InnoDB')->pluck('table_name')->all();
            if ($myisam !== []) {
                throw new RuntimeException('Non-InnoDB tables in the scratch database: '.implode(', ', $myisam));
            }
            self::$migrated = true;
            $this->startWorkers();
        }
        $this->withoutMiddleware(ConcurrencyWorker::MIDDLEWARE);
        $this->seedStore();
        $this->metricsBefore = $this->metrics();
    }

    public static function tearDownAfterClass(): void
    {
        foreach (self::$workers as $worker) {
            fclose($worker['pipes'][0]);
            proc_close($worker['process']);
        }
        self::$workers = [];
        if (self::$migrated) {
            ScratchDatabase::drop();
            self::$migrated = false;
            fwrite(STDERR, "\n[concurrency] dropped scratch database ".ScratchDatabase::NAME."\n");
        }
        parent::tearDownAfterClass();
    }

    private function startWorkers(): void
    {
        foreach ([0, 1] as $i) {
            $process = proc_open([PHP_BINARY, __DIR__.'/worker.php'], [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['file', storage_path("logs/concurrency-worker-{$i}.log"), 'a']], $pipes, base_path());
            self::$workers[$i] = ['process' => $process, 'pipes' => $pipes];
        }
        foreach (self::$workers as $i => $worker) {
            $ready = json_decode((string) fgets($worker['pipes'][1]), true);
            if (! ($ready['ready'] ?? false)) {
                throw new RuntimeException("Worker {$i} failed to boot; see storage/logs/concurrency-worker-{$i}.log");
            }
            self::$isolation = $ready['isolation'];
        }
    }

    /**
     * Sends both requests to the two worker processes, which spin until the same instant and then fire.
     *
     * @param  array{path: string, body: array, headers: array, hold_ms?: int, delay_ms?: int}  $a
     * @param  array{path: string, body: array, headers: array, hold_ms?: int, delay_ms?: int}  $b
     * @return array{0: array, 1: array}
     */
    protected function race(array $a, array $b): array
    {
        $goAt = microtime(true) + 0.03;
        foreach ([$a, $b] as $i => $cmd) {
            $cmd['path'] = '/api/v1/app/'.$cmd['path'];
            fwrite(self::$workers[$i]['pipes'][0], json_encode($cmd + ['go_at' => $goAt, 'owner_id' => $this->owner->id])."\n");
        }

        $results = [json_decode((string) fgets(self::$workers[0]['pipes'][1]), true), json_decode((string) fgets(self::$workers[1]['pipes'][1]), true)];
        $this->maxStartSkewMs = max($this->maxStartSkewMs, abs($results[0]['started'] - $results[1]['started']) * 1000);

        return $results;
    }

    protected function request(string $path, array $body, User $as, string $device, int $holdMs = 0, int $delayMs = 0): array
    {
        return ['path' => $path, 'body' => $body, 'headers' => $this->till($as, $device), 'hold_ms' => $holdMs, 'delay_ms' => $delayMs];
    }

    protected function seedStore(): void
    {
        SystemConfig::setVal('subscription_plans', ['tiers' => ['free' => ['features' => ['cloud_sync' => true], 'limits' => ['stores' => -1]]]]);
        $this->owner = $this->user('owner', 'store_owner');
        $this->store = Store::create(['user_id' => $this->owner->id, 'name' => 'Front', 'store_slug' => 'front-'.Str::random(8), 'device_id' => 'WEB-'.Str::random(8)]);
        $this->cashier = $this->user('cashier', 'sales_staff', $this->store->id, ['process_sales']);
        $this->manager = $this->user('manager', 'manager', $this->store->id, ['process_sales', 'manage_online_store', 'void_refund_sales']);
        $this->phone = Product::create(['user_id' => $this->owner->id, 'store_id' => $this->store->id, 'name' => 'Phone X', 'selling_price' => 500, 'unit_tracking' => 'imei']);
        $this->batch = StockBatch::create(['product_id' => $this->phone->id, 'store_id' => $this->store->id, 'batch_number' => 'B-'.Str::random(6), 'quantity' => 100000, 'cost_price' => 200, 'expiry_date' => now()->addYear()->toDateString()]);
        StockMovement::create(['stock_batch_id' => $this->batch->id, 'product_id' => $this->phone->id, 'store_id' => $this->store->id, 'movement_type' => 'purchase', 'quantity' => 100000, 'performed_by' => $this->owner->id]);
    }

    private function user(string $name, string $role, ?string $storeId = null, ?array $permissions = null): User
    {
        $groupId = $permissions === null ? null : PermissionGroup::create(['store_id' => $storeId, 'name' => $name, 'based_on_role' => $role, 'permissions' => $permissions])->id;

        return User::create([
            'first_name' => ucfirst($name), 'last_name' => 'Test', 'email' => $name.'-'.Str::random(10).'@dumosrx.com',
            'password' => bcrypt('password'), 'role' => $role, 'store_id' => $storeId, 'permission_group_id' => $groupId,
        ]);
    }

    protected function unit(): InventoryUnit
    {
        $unit = InventoryUnit::create(['store_id' => $this->store->id, 'product_id' => $this->phone->id, 'stock_batch_id' => $this->batch->id, 'imei_1' => (string) random_int(100000000000000, 999999999999999)]);
        $unit->forceFill(['identity_status' => 'verified'])->save();

        return $unit;
    }

    protected function order(int $quantity = 1): OnlineOrder
    {
        $order = OnlineOrder::create([
            'store_id' => $this->store->id, 'customer_name' => 'Jane Doe', 'customer_phone' => '08000000000', 'total_amount' => 500 * $quantity,
            'payment_method' => 'in_store', 'payment_status' => 'pending', 'order_status' => 'pending',
        ]);
        OnlineOrderItem::create(['online_order_id' => $order->id, 'product_id' => $this->phone->id, 'quantity' => $quantity, 'unit_price' => 500, 'subtotal' => 500 * $quantity]);

        return $order;
    }

    protected function till(User $user, string $device): array
    {
        return ['X-Store-Id' => $this->store->id, 'X-Device-Id' => $device, 'X-Device-Label' => "Till {$device}", 'X-App-Version' => '0.0.43', 'X-Acting-User-Id' => $user->id];
    }

    protected function tillPost(string $path, array $body, User $as, string $device): TestResponse
    {
        return $this->flushHeaders()->actingAs($this->owner)->withHeaders($this->till($as, $device))->postJson('/api/v1/app/'.$path, $body);
    }

    protected function claim(OnlineOrder $order, User $as, string $device): string
    {
        return $this->tillPost("online-orders/{$order->id}/claim", [], $as, $device)->assertOk()->json('claim_token');
    }

    protected function allocationBody(OnlineOrder $order, string $token, array $unitIds): array
    {
        $itemId = $order->items()->value('id');

        return ['claim_token' => $token, 'units' => array_map(fn ($id) => ['online_order_item_id' => $itemId, 'inventory_unit_id' => $id, 'picked_by' => 'scan'], $unitIds)];
    }

    protected function completeBody(OnlineOrder $order, string $token, array $unitIds): array
    {
        return ['claim_token' => $token, 'snapshot' => $this->snapshot($order, $unitIds)];
    }

    protected function snapshot(OnlineOrder $order, array $unitIds): array
    {
        $order->refresh();
        $saleId = $order->fulfilment_sale_id;
        $itemId = (string) Str::uuid();
        $quantity = count($unitIds);
        $at = now()->toIso8601String();

        return [
            'schema_version' => 1, 'app_version' => '0.0.43', 'order_id' => $order->id, 'planned_at' => $at,
            'sale' => [
                'id' => $saleId, 'transaction_number' => "ONL-{$order->id}", 'store_id' => $this->store->id, 'user_id' => $this->cashier->id,
                'subtotal' => (float) $order->total_amount, 'total_amount' => (float) $order->total_amount, 'amount_paid' => (float) $order->total_amount,
                'change_given' => 0, 'payment_method' => 'in_store', 'payment_status' => 'completed', 'created_at' => $at,
            ],
            'sale_items' => [[
                'id' => $itemId, 'sale_id' => $saleId, 'product_id' => $this->phone->id, 'quantity' => $quantity, 'unit_price' => 500,
                'total_price' => 500 * $quantity, 'cost_price' => 200, 'stock_batch_id' => $this->batch->id, 'created_at' => $at,
            ]],
            'sale_item_batches' => [['id' => (string) Str::uuid(), 'sale_item_id' => $itemId, 'stock_batch_id' => $this->batch->id, 'quantity' => $quantity, 'created_at' => $at]],
            'stock_movements' => array_map(fn ($id) => [
                'id' => (string) Str::uuid(), 'stock_batch_id' => $this->batch->id, 'product_id' => $this->phone->id, 'movement_type' => 'sale', 'quantity' => -1,
                'reference_id' => $saleId, 'reference_type' => 'sale', 'store_id' => $this->store->id, 'inventory_unit_id' => $id, 'performed_by' => $this->cashier->id, 'created_at' => $at,
            ], $unitIds),
            'device_picks' => array_map(fn ($id) => ['inventory_unit_id' => $id, 'picked_by' => 'scan'], $unitIds),
            'sale_services' => [],
            'stock_batches' => [],
        ];
    }

    protected function pushBody(array $snapshot): array
    {
        $changes = [['table_name' => 'sales', 'operation' => 'INSERT', 'record_id' => $snapshot['sale']['id'], 'payload' => $snapshot['sale']]];
        foreach (['sale_items', 'sale_item_batches', 'stock_movements'] as $table) {
            foreach ($snapshot[$table] as $row) {
                $changes[] = ['table_name' => $table, 'operation' => 'INSERT', 'record_id' => $row['id'], 'payload' => $row];
            }
        }

        return ['setup' => true, 'changes' => $changes];
    }

    /** @return array{deadlocks: int, lock_timeouts: int} */
    private function metrics(): array
    {
        $rows = DB::table('information_schema.innodb_metrics')->whereIn('name', ['lock_deadlocks', 'lock_timeouts'])->pluck('count', 'name');

        return ['deadlocks' => (int) ($rows['lock_deadlocks'] ?? 0), 'lock_timeouts' => (int) ($rows['lock_timeouts'] ?? 0)];
    }

    /**
     * @param  array<string, int>  $outcomes  outcome label => iterations
     * @param  list<string>  $failures
     */
    private function report(string $scenario, int $iterations, array $outcomes, int $retriedAttempts, array $failures): void
    {
        $after = $this->metrics();
        $deadlocks = $after['deadlocks'] - $this->metricsBefore['deadlocks'];
        $timeouts = $after['lock_timeouts'] - $this->metricsBefore['lock_timeouts'];
        $this->metricsBefore = $after;
        ksort($outcomes);
        $line = sprintf("[concurrency] %s | isolation=%s | iterations=%d | passed=%d | outcomes=%s | retried_transactions=%d | innodb_deadlocks=%d | lock_wait_timeouts=%d | max_start_skew_ms=%.3f\n",
            $scenario, self::$isolation, $iterations, $iterations - count($failures), json_encode($outcomes), $retriedAttempts, $deadlocks, $timeouts, $this->maxStartSkewMs);
        $this->maxStartSkewMs = 0;
        fwrite(STDERR, $line);
        if ($deadlocks > 0) {
            $status = (string) DB::selectOne('SHOW ENGINE INNODB STATUS')->Status;
            preg_match('/LATEST DETECTED DEADLOCK\n-+\n(.*?)\n-{5,}\nTRANSACTIONS/s', $status, $m);
            fwrite(STDERR, "[concurrency] latest deadlock:\n".($m[1] ?? $status)."\n");
        }

        $this->assertSame([], array_slice($failures, 0, 5), "{$scenario}: ".count($failures)." of {$iterations} iterations broke an invariant");
        $this->assertSame(0, $deadlocks, "{$scenario}: InnoDB detected {$deadlocks} deadlocks");
    }

    /** @param callable(int): array{0: string, 1: int, 2: ?string} $iteration returns [outcome label, retried transactions, failure or null] */
    protected function repeat(string $scenario, callable $iteration): void
    {
        $iterations = (int) (getenv('DUMOS_CONCURRENCY_ITERATIONS') ?: self::ITERATIONS);
        $outcomes = [];
        $retried = 0;
        $failures = [];
        for ($i = 0; $i < $iterations; $i++) {
            [$label, $retries, $failure] = $iteration($i);
            $outcomes[$label] = ($outcomes[$label] ?? 0) + 1;
            $retried += $retries;
            if ($failure !== null) {
                $failures[] = "#{$i} {$label}: {$failure}";
            }
        }
        $this->report($scenario, $iterations, $outcomes, $retried, $failures);
    }

    protected static function outcome(array $a, array $b): string
    {
        return "{$a['status']}:{$a['code']} / {$b['status']}:{$b['code']}";
    }

    protected static function retries(array ...$results): int
    {
        return array_sum(array_map(fn ($r) => max(0, $r['order_lock_attempts'] - 1), $results));
    }
}
