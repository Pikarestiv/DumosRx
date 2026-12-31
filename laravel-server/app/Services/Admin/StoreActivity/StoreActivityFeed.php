<?php

namespace App\Services\Admin\StoreActivity;

use App\Models\ActivityLog;
use App\Models\Store;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Schema;

class StoreActivityFeed
{
    public const KINDS = ['all', 'sales', 'stock', 'people'];

    public const PAGE_SIZE = 50;

    public const WINDOW = 1000;

    public const READ_BUDGET = 10000;

    public const UNINDEXED_READ_BUDGET = 2000;

    public function __construct(private StoreActivityEvents $events) {}

    public function page(Store $store, string $kind, ?string $cursor, bool $withMoney): array
    {
        $timezone = $store->timezone ?: 'UTC';
        [$groups, $nextCursor, $truncated] = $this->fold($store->id, $kind, $timezone, self::decodeCursor($cursor));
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
            'truncated' => $truncated,
        ];
    }

    private function fold(string $storeId, string $kind, string $timezone, ?array $after): array
    {
        $groups = [];
        $read = 0;
        $budget = self::hasStoreTimeIndex() ? self::READ_BUDGET : self::UNINDEXED_READ_BUDGET;

        while (true) {
            $window = $this->window($storeId, $after);
            $read += $window->count();

            foreach ($this->candidates($window->pluck('id')->all()) as $row) {
                $class = StoreActivityEvents::classify($row);
                if ($kind !== 'all' && $class['kind'] !== $kind) {
                    continue;
                }

                $date = $row->created_at->copy()->setTimezone($timezone)->format('Y-m-d');
                $last = array_key_last($groups);

                if ($last !== null && $groups[$last]['key'] === $class['key'] && $groups[$last]['date'] === $date) {
                    $groups[$last]['rows'][] = $row;

                    continue;
                }

                $groups = $this->settleLast($groups, $kind);
                if (count($groups) === self::PAGE_SIZE) {
                    $oldest = end($groups[self::PAGE_SIZE - 1]['rows']);

                    return [$groups, self::encodeCursor($oldest->created_at, $oldest->id), false];
                }
                $groups[] = $class + ['date' => $date, 'rows' => [$row]];
            }

            if ($window->count() < self::WINDOW) {
                return [$this->settleLast($groups, $kind), null, false];
            }

            $edge = $window->last();
            $after = [$edge->created_at, $edge->id];
            if ($read >= $budget) {
                return [$this->settleLast($groups, $kind), self::encodeCursor(...$after), true];
            }
        }
    }

    private function settleLast(array $groups, string $kind): array
    {
        $last = array_key_last($groups);
        if ($last === null) {
            return $groups;
        }

        $groups[$last] = StoreActivityEvents::settle($groups[$last]);
        if ($kind !== 'all' && $groups[$last]['kind'] !== $kind) {
            array_pop($groups);
        }

        return $groups;
    }

    private function window(string $storeId, ?array $after): Collection
    {
        return ActivityLog::query()
            ->where('store_id', $storeId)
            ->whereNotNull('created_at')
            ->when($after, function (Builder $q) use ($after) {
                $at = $after[0]->format('Y-m-d H:i:s');
                $q->where('created_at', '<=', $at)
                    ->where(fn (Builder $older) => $older->where('created_at', '<', $at)->orWhere('id', '<', $after[1]));
            })
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->limit(self::WINDOW)
            ->get(['id', 'created_at']);
    }

    private function candidates(array $ids): Collection
    {
        if ($ids === []) {
            return collect();
        }

        return ActivityLog::query()
            ->whereIn('id', $ids)
            ->visibleToCurrentOperator()
            ->whereNotIn('action', StoreActivityEvents::HIDDEN_ACTIONS)
            ->where(fn (Builder $q) => $q->whereNotIn('action', StoreActivityEvents::GENERIC_ACTIONS)
                ->orWhere(fn (Builder $generic) => $generic
                    ->where(fn (Builder $t) => $t->whereNull('properties->table_name')
                        ->orWhereNotIn('properties->table_name', StoreActivityEvents::CHILD_TABLES))
                    ->where(fn (Builder $c) => $c->whereNull('correlation_id')
                        ->orWhere(fn (Builder $anchor) => $anchor->where('action', 'INSERT')
                            ->whereIn('properties->table_name', StoreActivityEvents::CORRELATED_ANCHOR_TABLES)))))
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->get([
                'id', 'user_id', 'action', 'description', 'correlation_id', 'occurrence_count', 'created_at',
                'properties->table_name as table_ref', 'properties->record_id as record_ref',
            ]);
    }

    private static function hasStoreTimeIndex(): bool
    {
        return once(fn () => Schema::hasIndex((new ActivityLog)->getTable(), ['store_id', 'created_at']));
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
