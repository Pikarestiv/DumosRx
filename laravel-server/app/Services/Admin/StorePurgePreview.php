<?php

namespace App\Services\Admin;

use App\Models\DeviceQueueReport;
use App\Models\Store;
use App\Models\Storefront;
use App\Models\User;
use App\Services\Admin\Concerns\ResolvesDeviceLabels;
use App\Support\CurrencyTotals;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/** Read-only counts of what AdminStoreDeletionService::purgeStore would remove. See docs/ADMIN_STORE_LIFECYCLE.md. */
class StorePurgePreview
{
    use ResolvesDeviceLabels;

    public function __construct(
        private AdminStoreMetricsService $metrics,
        private AdminStoreDeletionService $deletion,
    ) {}

    /** @return array<string, mixed>|null */
    public function forStore(string $storeId, User $actor): ?array
    {
        $store = Store::withTrashed()->find($storeId);

        if (! $store) {
            return null;
        }

        $otherStores = $this->ownerOtherStores($store);
        $ownerDeletedToo = $store->user_id && $otherStores === 0;
        $sales = $this->metrics->salesQuery($store)
            ->selectRaw('COUNT(*) as sales_count, COALESCE(SUM(total_amount), 0) as sales_total')
            ->first();
        $salesCount = (int) ($sales->sales_count ?? 0);

        return [
            'store_id' => $store->id,
            'store_name' => $store->name,
            'sales_count' => $salesCount,
            'voided_sales_count' => $this->removableSales($store)->count() - $salesCount,
            'sales_amount' => CurrencyTotals::format($store->currency, (float) ($sales->sales_total ?? 0)),
            'products_count' => DB::table('products')->where('store_id', $store->id)->count(),
            'customers_count' => DB::table('customers')->where('store_id', $store->id)->count(),
            'sign_ins_count' => $this->signInsRemoved($store, $ownerDeletedToo),
            'owner_deleted_too' => $ownerDeletedToo,
            'owner_other_stores_count' => $otherStores,
            'online_store_removed' => $ownerDeletedToo && Storefront::withTrashed()->where('user_id', $store->user_id)->exists(),
            'unsent_changes' => $this->unsentChanges($store->id),
            'blocked_reason' => $this->deletion->purgeBlockReason($store, $actor),
        ];
    }

    private function ownerOtherStores(Store $store): int
    {
        return $store->user_id
            ? Store::withTrashed()->where('user_id', $store->user_id)->whereKeyNot($store->id)->count()
            : 0;
    }

    private function signInsRemoved(Store $store, bool $ownerDeletedToo): int
    {
        return User::withTrashed()->where('store_id', $store->id)
            ->when($ownerDeletedToo, fn ($query) => $query->orWhere('id', $store->user_id))
            ->count();
    }

    private function removableSales(Store $store): Builder
    {
        return DB::table('sales')->where(fn ($scope) => $scope->where('store_id', $store->id)
            ->orWhere(fn ($legacy) => $legacy->whereNull('store_id')->where(fn ($cashier) => $cashier
                ->where('cashier_id', $store->user_id)
                ->orWhereIn('cashier_id', DB::table('users')->select('id')->where('store_id', $store->id)))));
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
