<?php

namespace App\Services\Admin\StoreActivity;

use App\Models\ActivityLog;
use App\Models\Store;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;

class StoreActivityFeed
{
    public const KINDS = ['all', 'sales', 'stock', 'people'];

    public const PAGE_SIZE = 50;

    public const CHUNK = 500;

    public const SCAN_CAP = 5000;

    public function __construct(private StoreActivityEvents $events) {}

    public function page(Store $store, string $kind, ?string $cursor, bool $withMoney): array
    {
        $timezone = $store->timezone ?: 'UTC';
        [$groups, $nextCursor] = $this->fold($store->id, $kind, $timezone, self::decodeCursor($cursor));
        $events = $this->events->describe($groups, $store, $timezone, $withMoney);

        $days = [];
        foreach ($events as $index => $event) {
            $date = $groups[$index]['date'];
            if ($days === [] || end($days)['date'] !== $date) {
                $days[] = ['date' => $date, 'events' => []];
            }
            $days[array_key_last($days)]['events'][] = $event;
        }

        return [
            'time_zone' => $timezone,
            'store_today' => Carbon::now($timezone)->format('Y-m-d'),
            'currency' => $store->currency,
            'days' => $days,
            'next_cursor' => $nextCursor,
        ];
    }

    private function fold(string $storeId, string $kind, string $timezone, ?array $after): array
    {
        $groups = [];
        $scanned = 0;

        while (true) {
            $rows = $this->candidates($storeId, $after);

            foreach ($rows as $row) {
                $after = [$row->created_at, $row->id];
                $scanned++;
                $class = StoreActivityEvents::classify($row);

                if ($kind === 'all' || $class['kind'] === $kind) {
                    $date = $row->created_at->copy()->setTimezone($timezone)->format('Y-m-d');
                    $last = $groups === [] ? null : $groups[array_key_last($groups)];

                    if ($last && $last['key'] === $class['key'] && $last['date'] === $date) {
                        $groups[array_key_last($groups)]['rows'][] = $row;
                    } elseif (count($groups) === self::PAGE_SIZE) {
                        $oldest = end($groups[self::PAGE_SIZE - 1]['rows']);

                        return [$groups, self::encodeCursor($oldest->created_at, $oldest->id)];
                    } else {
                        $groups[] = $class + ['date' => $date, 'rows' => [$row]];
                    }
                }

                if ($scanned >= self::SCAN_CAP) {
                    return [$groups, self::encodeCursor(...$after)];
                }
            }

            if ($rows->count() < self::CHUNK) {
                return [$groups, null];
            }
        }
    }

    private function candidates(string $storeId, ?array $after): Collection
    {
        return ActivityLog::query()
            ->where('store_id', $storeId)
            ->visibleToCurrentOperator()
            ->whereNotIn('action', StoreActivityEvents::HIDDEN_ACTIONS)
            ->where(fn (Builder $q) => $q->whereNotIn('action', StoreActivityEvents::GENERIC_ACTIONS)
                ->orWhere(fn (Builder $generic) => $generic
                    ->where(fn (Builder $t) => $t->whereNull('properties->table_name')
                        ->orWhereNotIn('properties->table_name', StoreActivityEvents::CHILD_TABLES))
                    ->where(fn (Builder $c) => $c->whereNull('correlation_id')
                        ->orWhere(fn (Builder $anchor) => $anchor->where('action', 'INSERT')
                            ->whereIn('properties->table_name', StoreActivityEvents::CORRELATED_ANCHOR_TABLES)))))
            ->when($after, fn (Builder $q) => $q->where(fn (Builder $older) => $older
                ->where('created_at', '<', $after[0]->format('Y-m-d H:i:s'))
                ->orWhere(fn (Builder $tie) => $tie->where('created_at', $after[0]->format('Y-m-d H:i:s'))->where('id', '<', $after[1]))))
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->limit(self::CHUNK)
            ->get([
                'id', 'user_id', 'action', 'description', 'correlation_id', 'occurrence_count', 'created_at',
                'properties->table_name as table_ref', 'properties->record_id as record_ref',
            ]);
    }

    private static function encodeCursor(Carbon $at, int $id): string
    {
        return base64_encode(json_encode([$at->copy()->utc()->toIso8601String(), $id]));
    }

    private static function decodeCursor(?string $cursor): ?array
    {
        $decoded = $cursor ? json_decode((string) base64_decode($cursor, true), true) : null;

        if (! is_array($decoded) || count($decoded) !== 2 || ! is_string($decoded[0]) || ! is_int($decoded[1])) {
            return null;
        }

        try {
            return [Carbon::parse($decoded[0])->utc(), $decoded[1]];
        } catch (\Throwable) {
            return null;
        }
    }
}
