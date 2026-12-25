<?php

namespace App\Services\Admin\StoreStatus;

use App\Models\ActivityLog;
use App\Models\DeviceQueueReport;
use App\Models\DeviceStockReport;
use App\Models\DeviceTableReport;
use App\Models\User;
use App\Services\Admin\DeviceQueueReportService;
use App\Services\Admin\StockDivergenceService;
use App\Services\Admin\TableAgreementService;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

final class SyncDeviceForgetter
{
    public function __construct(
        private DeviceQueueReportService $queue,
        private StockDivergenceService $stock,
        private TableAgreementService $tables,
    ) {}

    /** @return array{queue: int, stock: int, table: int}|null null when the store holds no report from this device */
    public function forget(string $storeId, string $deviceId, User $admin): ?array
    {
        return DB::transaction(function () use ($storeId, $deviceId, $admin) {
            $queue = DeviceQueueReport::where('store_id', $storeId)->where('device_id', $deviceId)->first();
            $lastReportAt = collect([DeviceQueueReport::class, DeviceStockReport::class, DeviceTableReport::class])
                ->map(fn (string $model) => $model::where('store_id', $storeId)->where('device_id', $deviceId)->max('reported_at'))
                ->filter()
                ->max();

            abort_if(
                $lastReportAt !== null && ! SyncStateResolver::stopped(Carbon::parse($lastReportAt)->toIso8601String(), now()),
                422,
                'This device reported in the last '.config('store_status.stopped_after_days').' days, so it is still in use. Only a device that has stopped reporting can be removed.',
            );

            $deleted = [
                'queue' => $this->queue->forget($storeId, $deviceId),
                'stock' => $this->stock->forget($storeId, $deviceId),
                'table' => $this->tables->forget($storeId, $deviceId),
            ];

            if (array_sum($deleted) === 0) {
                return null;
            }

            ActivityLog::create([
                'user_id' => $admin->id,
                'store_id' => $storeId,
                'action' => 'ADMIN_SYNC_DEVICE_FORGOTTEN',
                'description' => 'Admin removed a device from the store\'s sync list',
                'properties' => [
                    'device_id' => $deviceId,
                    'queue_depth_at_last_report' => $queue?->queue_depth,
                    'last_report_at' => $lastReportAt === null ? null : Carbon::parse($lastReportAt)->toIso8601String(),
                ],
            ]);

            StoreStatusSnapshotWriter::refreshLater($storeId);

            return $deleted;
        });
    }
}
