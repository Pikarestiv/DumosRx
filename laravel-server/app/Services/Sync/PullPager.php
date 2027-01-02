<?php

namespace App\Services\Sync;

/** Design notes: docs/SYNC_SERVER_RATIONALE.md#pullpager */
class PullPager
{
    private array $hasSyncedAtColumnCache = [];

    public const PAGE_SIZE = 500;

    public function pageLimit(mixed $requested): int
    {
        $limit = filter_var($requested, FILTER_VALIDATE_INT);

        return $limit === false || $limit < 1 ? self::PAGE_SIZE : min($limit, self::PAGE_SIZE);
    }

    public function applyPullCursor($query, string $table, $lastSynced): void
    {
        if ($lastSynced && $table !== 'stores') {
            $parsedLastSynced = \Carbon\Carbon::parse($lastSynced)->setTimezone('UTC')->format('Y-m-d H:i:s');
            $physicalTable = $query->getModel()->getTable();
            if (! isset($this->hasSyncedAtColumnCache[$physicalTable])) {
                $this->hasSyncedAtColumnCache[$physicalTable] =
                    \Illuminate\Support\Facades\Schema::hasColumn($physicalTable, '_synced_at');
            }
            if ($this->hasSyncedAtColumnCache[$physicalTable]) {
                $query->where(function ($q) use ($parsedLastSynced) {
                    $q->where('_synced_at', '>', $parsedLastSynced)
                        ->orWhere('updated_at', '>', $parsedLastSynced);
                });
            } else {
                $query->where('updated_at', '>', $parsedLastSynced);
            }
        }
    }

    public function fetchPullPage($query, string $table, int $offset, ?array $cursor = null, int $limit = self::PAGE_SIZE): array
    {
        if ($table === 'stores') {
            return [$query->get(), false];
        }

        if ($cursor) {
            // The column format, not ISO8601 - SQLite compares datetimes as
            // text (docs/SYNC_PULL_PAGINATION.md, "Why keyset, not OFFSET").
            $at = \Carbon\Carbon::parse($cursor['updated_at'])
                ->setTimezone('UTC')
                ->format($query->getModel()->getDateFormat());
            $id = $table === 'audit_logs' ? $this->auditCursorRowId($query, $at, $cursor['id']) : $cursor['id'];

            $query->where(function ($q) use ($at, $id) {
                $q->where('updated_at', '>', $at)
                    ->orWhere(function ($q2) use ($at, $id) {
                        $q2->where('updated_at', '=', $at)->where('id', '>', $id);
                    });
            });
            $page = $query->orderBy('updated_at')->orderBy('id')->limit($limit + 1)->get();
        } else {
            $page = $query->orderBy('updated_at')->orderBy('id')
                ->skip($offset)->limit($limit + 1)->get();
        }

        $hasMore = $page->count() > $limit;

        return [$hasMore ? $page->slice(0, $limit) : $page, $hasMore];
    }

    private function auditCursorRowId($query, string $at, int|string|float|bool $id): int|string
    {
        if (is_int($id) || ctype_digit((string) $id)) {
            return $id;
        }

        // An unresolvable cursor row restarts its second: one page may repeat, none is skipped (A-578).
        return (clone $query)->where('updated_at', $at)->where('properties->client_id', (string) $id)->min('id') ?? 0;
    }

    public function normalizePageCursor($cursor): ?array
    {
        if (! is_array($cursor) || ! isset($cursor['updated_at'], $cursor['id'])) {
            return null;
        }

        if (! is_scalar($cursor['updated_at']) || ! is_scalar($cursor['id'])) {
            return null;
        }

        try {
            \Carbon\Carbon::parse($cursor['updated_at']);
        } catch (\Exception $e) {
            return null;
        }

        return ['updated_at' => $cursor['updated_at'], 'id' => $cursor['id']];
    }
}
