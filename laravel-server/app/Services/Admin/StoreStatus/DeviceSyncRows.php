<?php

namespace App\Services\Admin\StoreStatus;

use Illuminate\Support\Carbon;

final class DeviceSyncRows
{
    /**
     * @param  array<int, array<string, mixed>>  $queue  DeviceQueueReportService::forStore()['devices']
     * @param  array<int, array<string, mixed>>  $stock  StockDivergenceService::forStore()['devices']
     * @param  array<int, array<string, mixed>>  $table  TableAgreementService::forStore()['devices']
     * @return list<array{device_id: string, queue: ?array, stock: ?array, table: ?array, last_report_at: ?string}>
     */
    public static function merge(array $queue, array $stock, array $table): array
    {
        $rows = [];

        foreach (['queue' => $queue, 'stock' => $stock, 'table' => $table] as $source => $devices) {
            foreach ($devices as $device) {
                $id = (string) $device['device_id'];
                $rows[$id] ??= ['device_id' => $id, 'queue' => null, 'stock' => null, 'table' => null, 'last_report_at' => null];
                $rows[$id][$source] = $device;
                $rows[$id]['last_report_at'] = self::newer($rows[$id]['last_report_at'], $device['reported_at'] ?? null);
            }
        }

        return array_values($rows);
    }

    private static function newer(?string $current, ?string $candidate): ?string
    {
        if ($candidate === null || ($current !== null && Carbon::parse($current)->gte(Carbon::parse($candidate)))) {
            return $current;
        }

        return $candidate;
    }
}
