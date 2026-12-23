<?php

namespace Tests\Concurrency;

use App\Models\User;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Testing\Concerns\InteractsWithAuthentication;
use Illuminate\Foundation\Testing\Concerns\InteractsWithContainer;
use Illuminate\Foundation\Testing\Concerns\MakesHttpRequests;
use Illuminate\Support\Facades\DB;
use Throwable;

final class ConcurrencyWorker
{
    use InteractsWithAuthentication, InteractsWithContainer, MakesHttpRequests;

    public const MIDDLEWARE = [
        \App\Http\Middleware\CheckAccountStatus::class,
        \App\Http\Middleware\CheckPermission::class,
        \App\Http\Middleware\CheckSubscription::class,
        \App\Http\Middleware\EnsureEmailIsVerified::class,
        \Illuminate\Routing\Middleware\ThrottleRequests::class,
    ];

    private int $holdMs = 0;

    private bool $holdArmed = false;

    private bool $holdPending = false;

    private int $orderLocks = 0;

    public function __construct(public Application $app) {}

    public function run(): void
    {
        ScratchDatabase::use();
        $this->withoutMiddleware(self::MIDDLEWARE);
        DB::connection()->beforeExecuting(fn (string $query) => $this->observe(strtolower($query)));
        $this->send(['ready' => true, 'pid' => getmypid(), 'isolation' => DB::selectOne('SELECT @@transaction_isolation AS i')->i]);

        while (($line = fgets(STDIN)) !== false) {
            $this->send($this->perform(json_decode($line, true)));
        }
    }

    /** Pauses right after this request first locks an inventory_units row, so the other worker queues on that lock. */
    private function observe(string $query): void
    {
        if ($this->holdPending) {
            $this->holdPending = false;
            usleep($this->holdMs * 1000);
        }
        if (str_contains($query, 'for update') && str_contains($query, '`online_orders`')) {
            $this->orderLocks++;
        }
        if ($this->holdArmed && str_contains($query, 'for update') && str_contains($query, '`inventory_units`')) {
            $this->holdArmed = false;
            $this->holdPending = true;
        }
    }

    private function perform(array $cmd): array
    {
        $owner = User::findOrFail($cmd['owner_id']);
        $this->holdMs = (int) ($cmd['hold_ms'] ?? 0);
        $this->holdArmed = $this->holdMs > 0;
        $this->holdPending = false;
        $this->orderLocks = 0;
        $this->app['auth']->forgetGuards();

        $goAt = $cmd['go_at'] + ($cmd['delay_ms'] ?? 0) / 1000;
        while (microtime(true) < $goAt) {
        }
        $started = microtime(true);
        try {
            $response = $this->flushHeaders()->actingAs($owner)->withHeaders($cmd['headers'])->postJson($cmd['path'], $cmd['body']);
            $status = $response->status();
            $json = $response->json();
        } catch (Throwable $e) {
            $status = 0;
            $json = ['exception' => get_class($e), 'message' => $e->getMessage()];
        }

        return [
            'status' => $status,
            'code' => $json['code'] ?? null,
            'json' => $json,
            'order_lock_attempts' => $this->orderLocks,
            'started' => $started,
            'ms' => round((microtime(true) - $started) * 1000, 1),
        ];
    }

    private function send(array $payload): void
    {
        fwrite(STDOUT, json_encode($payload)."\n");
        fflush(STDOUT);
    }
}
