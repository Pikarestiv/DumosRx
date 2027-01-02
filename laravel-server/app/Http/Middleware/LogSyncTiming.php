<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Symfony\Component\HttpFoundation\Response;

class LogSyncTiming
{
    public function handle(Request $request, Closure $next): Response
    {
        $startedAt = hrtime(true);
        $response = $next($request);
        $durationMs = (int) ((hrtime(true) - $startedAt) / 1e6);

        $level = $this->level($response, $durationMs);

        if ($level !== null) {
            Log::{$level}('sync.timing', $this->context($request, $response, $durationMs));
        }

        return $response;
    }

    private function level(Response $response, int $durationMs): ?string
    {
        if ($response->getStatusCode() >= 400 || $durationMs >= (int) config('dumos.sync_timing_slow_ms')) {
            return 'warning';
        }

        $sampleOneIn = (int) config('dumos.sync_timing_sample_one_in');

        return $sampleOneIn > 0 && random_int(1, $sampleOneIn) === 1 ? 'info' : null;
    }

    /** @return array<string, mixed> */
    private function context(Request $request, Response $response, int $durationMs): array
    {
        $tables = $request->attributes->get('sync_pull_timings');
        $operation = $request->route()?->getActionMethod();

        return array_filter([
            'operation' => $operation,
            'status' => $response->getStatusCode(),
            'duration_ms' => $durationMs,
            'store_id' => $request->header('X-Store-Id'),
            'device_id' => $request->header('X-Device-Id'),
            'app_version' => $request->header('X-App-Version'),
            'user_id' => $request->user()?->id,
            'response_bytes' => strlen((string) $response->getContent()),
            'changes_sent' => $operation === 'push' ? count((array) $request->input('changes', [])) : null,
            'rows' => $tables === null ? null : array_sum(array_column($tables, 'rows')),
            'tables' => $tables,
            'rate_limit_remaining' => $response->headers->get('X-RateLimit-Remaining'),
            'retry_after' => $response->headers->get('Retry-After'),
        ], fn ($value) => $value !== null);
    }
}
