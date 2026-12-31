<?php

namespace App\Services\Sync;

use App\Models\SyncFailure;
use App\Models\SyncHealthDaily;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;

class SyncFailureRecorder
{
    /** The reasons push() emits structurally. Anything else is an exception
     * message: see canonicalReason(). */
    public const KNOWN_REASONS = [
        'forbidden',
        'permission_denied',
        'unsupported_operation',
        'quantity_received_exceeds_ordered',
        'draft_locked',
        'version_conflict',
        'stale_timestamp',
        'email_in_use',
        'online_order_duplicate',
        // Whole-request outcomes (PG-18). These never reach the per-change
        // loop, so without them a store that syncs nothing contributes
        // nothing and the platform success rate reads 100%.
        'sync_disabled',
        'sync_throttled',
        'store_limit_exceeded',
        'server_error',
        // Not a refusal: the change was ACCEPTED with a corrected reference.
        // Counted in neither tally; see A-302.
        'cross_store_reference',
    ];

    /** Routine multi-device outcomes, not failures. Kept out of the success
     * rate's denominator — see laravel-server/AGENTS.md. */
    private const CONFLICT_REASONS = ['version_conflict', 'stale_timestamp'];

    private const FALLBACK_REASON = 'server_error';

    private const INSERT_CHUNK = 500;

    public function recordPushOutcome(
        array $failed,
        array $changes,
        ?string $storeId,
        ?string $userId,
        int $accepted,
        array $remapped = [],
        ?string $deviceId = null,
        ?string $appVersion = null
    ): void {
        $reasons = array_map(fn ($entry) => $this->canonicalReason($entry['reason'] ?? null), $failed);
        $conflicted = count(array_intersect($reasons, self::CONFLICT_REASONS));

        try {
            $source = $this->source($deviceId, $appVersion);
            $this->recordFailures($failed, $changes, $storeId, $userId, $source);
            // Accepted changes with a corrected reference: recorded as events,
            // absent from the response's `failed`, counted in neither tally.
            $this->recordFailures($remapped, $changes, $storeId, $userId, $source);
        } catch (\Throwable $e) {
            Log::warning('Sync failure rows not recorded: '.$e->getMessage());
        }

        $this->tally($storeId, $accepted, count($failed) - $conflicted, $conflicted);
    }

    /**
     * A push the server declined before judging any of its rows, so no row was
     * rejected and the interval will let the same batch through shortly. See
     * laravel-server/AGENTS.md, "Deferred is not refused".
     */
    private const DEFERRED_REASONS = ['sync_throttled'];

    /**
     * A push rejected before the per-change loop — the plan gate refusing, or
     * the request dying outright. The attempt itself must still count or the
     * store looks silent rather than broken (PG-18).
     */
    public function recordRejectedPush(
        ?string $storeId,
        ?string $userId,
        string $reason,
        int $changeCount,
        ?string $deviceId = null,
        ?string $appVersion = null
    ): void {
        if (! $storeId) {
            return;
        }

        try {
            $this->recordFailures(
                [['record_id' => null, 'reason' => $reason]],
                [],
                $storeId,
                $userId,
                $this->source($deviceId, $appVersion),
            );
        } catch (\Throwable $e) {
            Log::warning('Rejected-push failure row not recorded: '.$e->getMessage());
        }

        $refused = in_array($reason, self::DEFERRED_REASONS, true)
            ? 0
            : max(1, $changeCount);

        $this->tally($storeId, 0, $refused, 0);
    }

    /**
     * The deepest backlog any device of this store has reported today, so
     * accepted-versus-queued reads as a ratio instead of two unrelated
     * numbers. A gauge, not a counter: summing one device's queue depth
     * across every push of a day would count the same waiting edit once per
     * push. See docs/DEVICE_TABLE_AGREEMENT.md.
     */
    public function recordQueuePeak(?string $storeId, int $depth): void
    {
        if (! $storeId || $depth <= 0) {
            return;
        }

        try {
            $row = SyncHealthDaily::firstOrCreate(
                ['store_id' => $storeId, 'date' => now()->startOfDay()],
                ['pushes' => 0, 'changes_accepted' => 0, 'changes_refused' => 0, 'changes_conflicted' => 0]
            );

            SyncHealthDaily::whereKey($row->getKey())
                ->where('changes_queued_peak', '<', $depth)
                ->update(['changes_queued_peak' => $depth]);
        } catch (\Throwable $e) {
            Log::warning('Sync queue peak not recorded: '.$e->getMessage());
        }
    }

    /** Only known slugs are stored: a raw message is unbounded, embeds the
     *  failing SQL and its bindings, and would be a cardinality bomb. */
    private function canonicalReason(?string $reason): string
    {
        if ($reason !== null && in_array($reason, self::KNOWN_REASONS, true)) {
            return $reason;
        }

        if ($reason !== null && $reason !== '') {
            Log::warning('Sync push refusal with an unmapped reason: '.Str::limit($reason, 500));
        }

        return self::FALLBACK_REASON;
    }

    /** @return array{device_id: ?string, app_version: ?string} */
    private function source(?string $deviceId, ?string $appVersion): array
    {
        return [
            'device_id' => filled($deviceId) ? Str::limit(trim($deviceId), 255, '') : null,
            'app_version' => filled($appVersion) ? Str::limit(trim($appVersion), 32, '') : null,
        ];
    }

    /** @param array{device_id: ?string, app_version: ?string} $source */
    private function recordFailures(array $failed, array $changes, ?string $storeId, ?string $userId, array $source): void
    {
        if ($failed === []) {
            return;
        }

        $operations = [];
        foreach ($changes as $change) {
            $operations[$this->key($change)] = $change['operation'] ?? null;
        }

        $now = now();
        $rows = [];
        $withSource = SyncFailure::hasDeviceColumns();

        foreach ($failed as $entry) {
            $row = [
                'id' => (string) Str::uuid(),
                'store_id' => $storeId,
                'user_id' => $userId,
                'table_name' => Str::limit((string) ($entry['table_name'] ?? 'unknown'), 180, ''),
                'record_id' => $entry['record_id'] ?? null,
                'operation' => $operations[$this->key($entry)] ?? null,
                'reason' => $this->canonicalReason($entry['reason'] ?? null),
                'created_at' => $now,
            ];
            $rows[] = $withSource ? $row + $source : $row;
        }

        foreach (array_chunk($rows, self::INSERT_CHUNK) as $chunk) {
            SyncFailure::insert($chunk);
        }
    }

    private function key(array $row): string
    {
        return ($row['table_name'] ?? '').'|'.($row['record_id'] ?? '');
    }

    private function tally(?string $storeId, int $accepted, int $refused, int $conflicted): void
    {
        try {
            $row = SyncHealthDaily::firstOrCreate(
                ['store_id' => $storeId, 'date' => now()->startOfDay()],
                ['pushes' => 0, 'changes_accepted' => 0, 'changes_refused' => 0, 'changes_conflicted' => 0]
            );

            $row->increment('pushes');

            if ($accepted > 0) {
                $row->increment('changes_accepted', $accepted);
            }

            if ($refused > 0) {
                $row->increment('changes_refused', $refused);
            }

            if ($conflicted > 0) {
                $row->increment('changes_conflicted', $conflicted);
            }
        } catch (\Throwable $e) {
            Log::warning('Sync health tally not recorded: '.$e->getMessage());
        }
    }
}
