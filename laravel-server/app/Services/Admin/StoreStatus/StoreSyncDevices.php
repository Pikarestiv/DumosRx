<?php

namespace App\Services\Admin\StoreStatus;

use App\Models\Store;
use App\Models\SyncFailure;
use App\Models\User;
use App\Services\Admin\Concerns\ResolvesDeviceLabels;
use Illuminate\Support\Carbon;

final class StoreSyncDevices
{
    use ResolvesDeviceLabels;

    private const LIMIT = 50;

    private const COMPARED_TABLES = ['sales', 'sale_items', 'stock_movements'];

    private const MONEY_KEYS = ['device_value_sum', 'server_value_sum', 'value_delta'];

    public function __construct(private StoreSyncState $state, private SyncStateResolver $resolver) {}

    public function forStore(Store $store, bool $withMoney): array
    {
        $inputs = $this->state->inputs($store);
        $rows = $inputs['devices'];
        $ids = array_column($rows, 'device_id');
        $context = [
            'labels' => $this->deviceLabels($store->id, $ids),
            'nicknames' => $this->deviceNicknames($store->id, $ids),
            'versions' => $this->deviceAppVersions($ids),
            'shas' => $this->deviceBuildShas($ids),
            'users' => $this->userNames($rows),
            'refusals' => $this->firstRefusals($store->id, $rows),
        ];

        $live = [];
        $stopped = [];

        foreach ($rows as $row) {
            $verdict = $this->resolver->classify($row, now());
            $entry = $this->row($row, $verdict, $context, $withMoney);
            if ($verdict['stopped']) {
                $stopped[] = $entry;
            } else {
                $live[] = $entry;
            }
        }

        usort($live, fn (array $a, array $b) => $this->rank($a) <=> $this->rank($b));
        usort($stopped, fn (array $a, array $b) => $this->timestamp($b) <=> $this->timestamp($a));

        return [
            'summary' => $this->state->forStore($store, $inputs),
            'devices' => array_slice($live, 0, self::LIMIT),
            'stopped' => array_slice($stopped, 0, self::LIMIT),
        ];
    }

    private function row(array $row, array $verdict, array $context, bool $withMoney): array
    {
        $id = $row['device_id'];

        return [
            'device_id' => $id,
            'device_label' => $context['labels'][$id] ?? null,
            'device_nickname' => $context['nicknames'][$id] ?? null,
            'user_name' => $context['users'][$this->newestUserId($row)] ?? null,
            'app_version' => $context['versions'][$id] ?? null,
            'build_sha' => $context['shas'][$id] ?? null,
            'last_report_at' => $row['last_report_at'],
            'waiting' => $this->waiting($row['queue'], $context['refusals']),
            'records' => $this->records($row['table'], $verdict['records']),
            'stock' => $this->stock($row['stock'], $verdict['stock'], $withMoney),
        ];
    }

    private function waiting(?array $queue, array $refusals): ?array
    {
        return $queue === null ? null : [
            'queue_depth' => (int) $queue['queue_depth'],
            'stuck_count' => (int) $queue['stuck_count'],
            'stuck_items' => array_map(fn (array $item) => $item + [
                'operation' => $refusals[$this->key($item)]['operation'] ?? null,
                'first_refused_at' => $refusals[$this->key($item)]['first_refused_at'] ?? null,
            ], array_values(array_filter((array) ($queue['stuck_items'] ?? []), 'is_array'))),
            'truncated' => (bool) $queue['truncated'],
            'oldest_queued_seconds' => $queue['oldest_queued_seconds'] ?? null,
            'reported_at' => $queue['reported_at'],
        ];
    }

    private function records(?array $table, string $verdict): array
    {
        $tables = array_filter(
            (array) ($table['tables'] ?? []),
            fn ($t) => is_array($t) && (in_array($t['table'] ?? null, self::COMPARED_TABLES, true) || ($t['verdict'] ?? 'agrees') !== 'agrees'),
        );

        return [
            'verdict' => $verdict,
            'reported_at' => $table['reported_at'] ?? null,
            'tables' => array_values(array_map(fn (array $t) => [
                'table' => $t['table'],
                'device_rows' => (int) $t['device_rows'],
                'server_rows' => (int) $t['server_rows'],
                'row_delta' => (int) ($t['row_delta'] ?? ((int) $t['device_rows'] - (int) $t['server_rows'])),
                'verdict' => $t['verdict'] ?? 'agrees',
            ], $tables)),
        ];
    }

    private function stock(?array $stock, string $verdict, bool $withMoney): array
    {
        if ($stock === null) {
            return ['verdict' => $verdict, 'reported_at' => null];
        }

        $keys = ['reported_at', 'device_quantity_sum', 'server_quantity_sum', 'quantity_delta', 'device_batch_count', 'server_batch_count', 'batch_delta'];

        return ['verdict' => $verdict]
            + array_intersect_key($stock, array_flip($withMoney ? [...$keys, ...self::MONEY_KEYS] : $keys));
    }

    /** @return array<string, array{operation: ?string, first_refused_at: string}> */
    private function firstRefusals(string $storeId, array $rows): array
    {
        $items = array_merge(...array_map(fn (array $row) => (array) ($row['queue']['stuck_items'] ?? []), $rows));
        $recordIds = array_values(array_unique(array_filter(array_column($items, 'record_id'))));
        $found = [];

        foreach (array_chunk($recordIds, 500) as $chunk) {
            SyncFailure::where('store_id', $storeId)
                ->whereIn('record_id', $chunk)
                ->selectRaw('table_name, record_id, operation, MIN(created_at) as first_at')
                ->groupBy('table_name', 'record_id', 'operation')
                ->toBase()
                ->get()
                ->sortBy(fn ($refusal) => [Carbon::parse($refusal->first_at)->getTimestamp(), (string) $refusal->operation])
                ->each(function ($refusal) use (&$found) {
                    $found[$this->key((array) $refusal)] ??= [
                        'operation' => $refusal->operation,
                        'first_refused_at' => Carbon::parse($refusal->first_at)->toIso8601String(),
                    ];
                });
        }

        return $found;
    }

    private function key(array $item): string
    {
        return ($item['table_name'] ?? '').'|'.($item['record_id'] ?? '');
    }

    private function newestUserId(array $row): ?string
    {
        $reports = array_filter([$row['queue'], $row['stock'], $row['table']], fn ($r) => $r !== null && ! empty($r['user_id']));
        usort($reports, fn (array $a, array $b) => Carbon::parse($b['reported_at'])->getTimestamp() <=> Carbon::parse($a['reported_at'])->getTimestamp());

        return $reports[0]['user_id'] ?? null;
    }

    /** @return array<string, string> */
    private function userNames(array $rows): array
    {
        $ids = array_values(array_unique(array_filter(array_map(fn (array $row) => $this->newestUserId($row), $rows))));

        return $ids === [] ? [] : User::whereIn('id', $ids)->get(['id', 'first_name', 'last_name'])
            ->mapWithKeys(fn (User $user) => [$user->id => trim("{$user->first_name} {$user->last_name}")])
            ->all();
    }

    /** @return array{int, int, int} */
    private function rank(array $device): array
    {
        $stuck = (int) ($device['waiting']['stuck_count'] ?? 0);
        $tier = match (true) {
            $stuck > 0 => 0,
            $device['stock']['verdict'] === SyncStateResolver::RED => 1,
            in_array(SyncStateResolver::AMBER, [$device['stock']['verdict'], $device['records']['verdict']], true) => 2,
            $device['records']['verdict'] === SyncStateResolver::CATCHING_UP => 3,
            default => 4,
        };

        return [$tier, -$stuck, -$this->timestamp($device)];
    }

    private function timestamp(array $device): int
    {
        return $device['last_report_at'] === null ? 0 : Carbon::parse($device['last_report_at'])->getTimestamp();
    }
}
