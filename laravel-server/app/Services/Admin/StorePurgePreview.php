<?php

namespace App\Services\Admin;

use App\Models\DeviceQueueReport;
use App\Models\Store;
use App\Models\Storefront;
use App\Models\User;
use App\Services\Admin\Concerns\ResolvesDeviceLabels;
use App\Support\CurrencyTotals;
use Illuminate\Support\Facades\DB;

/** Read-only counts of what AdminStoreDeletionService::purgeStore would remove. See docs/ADMIN_STORE_LIFECYCLE.md. */
class StorePurgePreview
{
    use ResolvesDeviceLabels;

    public function __construct(private AdminStoreMetricsService $metrics) {}

    /** @return array<string, mixed>|null */
    public function forStore(string $storeId): ?array
    {
        $store = Store::withTrashed()->find($storeId);

        if (! $store) {
            return null;
        }

        $ownerDeletedToo = $this->ownerIsSolelyThisStore($store);
        $sales = $this->metrics->salesQuery($store)
            ->selectRaw('COUNT(*) as sales_count, COALESCE(SUM(total_amount), 0) as sales_total')
            ->first();

        return [
            'store_id' => $store->id,
            'store_name' => $store->name,
            'sales_count' => (int) ($sales->sales_count ?? 0),
            'sales_amount' => CurrencyTotals::format($store->currency, (float) ($sales->sales_total ?? 0)),
            'products_count' => $this->liveRows('products', $store->id),
            'customers_count' => $this->liveRows('customers', $store->id),
            'sign_ins_count' => $this->signInsRemoved($store, $ownerDeletedToo),
            'owner_deleted_too' => $ownerDeletedToo,
            'online_store_removed' => $ownerDeletedToo && Storefront::where('user_id', $store->user_id)->exists(),
            'unsent_changes' => $this->unsentChanges($store->id),
        ];
    }

    private function ownerIsSolelyThisStore(Store $store): bool
    {
        return $store->user_id
            && ! Store::withTrashed()->where('user_id', $store->user_id)->whereKeyNot($store->id)->exists();
    }

    private function signInsRemoved(Store $store, bool $ownerDeletedToo): int
    {
        return User::where('store_id', $store->id)
            ->when($ownerDeletedToo, fn ($query) => $query->orWhere('id', $store->user_id))
            ->count();
    }

    private function liveRows(string $table, string $storeId): int
    {
        return DB::table($table)->where('store_id', $storeId)->whereNull('deleted_at')->count();
    }

    /** @return list<array{device_id: string, device_label: string|null, changes: int, reported_at: string}> */
    private function unsentChanges(string $storeId): array
    {
        $reports = DeviceQueueReport::where('store_id', $storeId)
            ->where('queue_depth', '>', 0)
            ->orderByDesc('queue_depth')
            ->limit(50)
            ->get();
        $labels = $this->deviceLabels($storeId, $reports->pluck('device_id')->all());

        return $reports->map(fn (DeviceQueueReport $report) => [
            'device_id' => $report->device_id,
            'device_label' => $labels[$report->device_id] ?? null,
            'changes' => $report->queue_depth,
            'reported_at' => $report->reported_at->toIso8601String(),
        ])->values()->all();
    }
}
