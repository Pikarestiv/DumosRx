<?php

namespace App\Services\Admin\StoreStatus;

use App\Models\Store;
use App\Models\UserDevice;
use App\Services\Admin\AdminStoreOperationalMetricsService;
use App\Services\Admin\DeviceQueueReportService;
use App\Services\Admin\StockDivergenceService;
use App\Services\Admin\TableAgreementService;
use Illuminate\Support\Carbon;

class StoreSyncState
{
    public function __construct(
        private DeviceQueueReportService $queue,
        private StockDivergenceService $stock,
        private TableAgreementService $tables,
        private SyncStateResolver $resolver,
        private AdminStoreOperationalMetricsService $clock,
    ) {}

    /** @return array{devices: list<array<string, mixed>>, contact_at: ?Carbon} */
    public function inputs(Store $store): array
    {
        return [
            'devices' => DeviceSyncRows::merge(
                $this->queue->forStore($store->id)['devices'],
                $this->stock->forStore($store->id)['devices'],
                $this->tables->forStore($store->id)['devices'],
            ),
            'contact_at' => $this->contactAt($store),
        ];
    }

    /** @param array{devices: list<array<string, mixed>>, contact_at: ?Carbon}|null $inputs */
    public function forStore(Store $store, ?array $inputs = null): array
    {
        $inputs ??= $this->inputs($store);

        return $this->resolver->resolve($inputs['devices'], $inputs['contact_at'], now()) + [
            'last_sync_at' => $this->clock->clampToNow($store->last_sync_at)?->toIso8601String(),
        ];
    }

    public function contactAt(Store $store): ?Carbon
    {
        $deviceContact = UserDevice::where('store_id', $store->id)->max('last_synced_at');

        $latest = collect([$store->last_sync_at, $deviceContact])
            ->filter()
            ->map(fn ($value) => Carbon::parse($value))
            ->sortByDesc(fn (Carbon $value) => $value->getTimestamp())
            ->first();

        return $this->clock->clampToNow($latest);
    }
}
