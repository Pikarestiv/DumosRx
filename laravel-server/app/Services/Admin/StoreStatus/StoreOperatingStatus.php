<?php

namespace App\Services\Admin\StoreStatus;

use App\Models\Store;
use App\Models\SyncFailure;
use App\Services\Admin\AdminStoreMetricsService;
use App\Support\StoreTimezones;
use Carbon\CarbonInterface;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Carbon;

class StoreOperatingStatus
{
    public const LABELS = [
        'sync_failing' => 'Sync failing',
        'offline' => 'Offline',
        'setting_up' => 'Setting up',
        'quiet' => 'Quiet',
        'selling' => 'Selling',
    ];

    /** @var array<string, string|null> */
    private array $oldestStoreByOwner = [];

    public function __construct(
        private StoreSyncState $syncState,
        private AdminStoreMetricsService $sales,
    ) {}

    /**
     * @param  array{devices: list<array<string, mixed>>, contact_at: ?Carbon}|null  $syncInputs
     * @param  array<string, mixed>|null  $syncState  StoreSyncState::forStore() for the same inputs
     */
    public function forStore(Store $store, ?array $syncInputs = null, ?array $syncState = null): array
    {
        $now = now();
        $inputs = $syncInputs ?? $this->syncState->inputs($store);
        $maxSale = $this->sales($store, $now)->max('created_at');
        $lastSale = $maxSale === null ? null : Carbon::parse($maxSale, 'UTC');
        $key = $this->key($store, $inputs['devices'], $inputs['contact_at'], $lastSale, $now);

        return [
            'key' => $key,
            'label' => self::LABELS[$key],
            'contact_at' => $inputs['contact_at']?->toIso8601String(),
            'last_sale_at' => $lastSale?->toIso8601String(),
            'stuck_changes' => ($syncState ?? $this->syncState->forStore($store, $inputs))['counts']['stuck_changes'],
            'computed_at' => $now->toIso8601String(),
        ];
    }

    /** @return array{count: int, amount: float} */
    public function salesSince(Store $store, CarbonInterface $since): array
    {
        $row = $this->sales($store, now())->where('created_at', '>=', $since)
            ->selectRaw('COUNT(*) as sales_count, COALESCE(SUM(total_amount), 0) as amount')
            ->first();

        return ['count' => (int) ($row->sales_count ?? 0), 'amount' => (float) ($row->amount ?? 0)];
    }

    public function salesQuery(Store $store): Builder
    {
        return $this->sales($store, now());
    }

    public function timezone(Store $store): string
    {
        return $store->timezone && $store->timezone !== 'UTC'
            ? $store->timezone
            : StoreTimezones::forCurrency($store->currency);
    }

    private function key(Store $store, array $devices, ?Carbon $contactAt, ?Carbon $lastSale, CarbonInterface $now): string
    {
        $failingSince = $now->copy()->subHours((int) config('store_status.failing_window_hours'));
        $offlineBefore = $now->copy()->subHours((int) config('store_status.offline_after_hours'));
        $registeredAt = $store->created_at ?? $now;

        return match (true) {
            $contactAt !== null && $contactAt->gte($failingSince)
                && ($this->stuckSince($devices, $failingSince) || $this->rejectedSinceLastPush($store, $failingSince)) => 'sync_failing',
            ($contactAt === null || $contactAt->lt($offlineBefore)) && $registeredAt->lt($offlineBefore) => 'offline',
            ($lastSale === null || $contactAt === null) && $registeredAt->gte($now->copy()->subDays((int) config('store_status.setting_up_days'))) => 'setting_up',
            $contactAt !== null && $this->isQuiet($store, $lastSale, $now) => 'quiet',
            default => 'selling',
        };
    }

    private function stuckSince(array $devices, CarbonInterface $since): bool
    {
        foreach ($devices as $device) {
            $queue = $device['queue'] ?? null;

            if ($queue !== null && (int) $queue['stuck_count'] > 0 && Carbon::parse($queue['reported_at'])->gte($since)) {
                return true;
            }
        }

        return false;
    }

    private function rejectedSinceLastPush(Store $store, CarbonInterface $since): bool
    {
        return SyncFailure::where('store_id', $store->id)
            ->whereNull('record_id')
            ->where('table_name', 'unknown')
            ->whereIn('reason', (array) config('store_status.failing_rejection_reasons'))
            ->where('created_at', '>=', $since)
            ->when($store->last_sync_at, fn ($query, $lastPush) => $query->where('created_at', '>', $lastPush))
            ->exists();
    }

    private function isQuiet(Store $store, ?Carbon $lastSale, CarbonInterface $now): bool
    {
        if ($lastSale === null) {
            return true;
        }

        $timezone = $this->timezone($store);
        $quietAfter = (int) config('store_status.quiet_selling_days');

        if (SellingDays::missedSince($lastSale, range(0, 6), $now, $timezone) < $quietAfter) {
            return false;
        }

        $saleTimes = $this->sales($store, $now)
            ->where('created_at', '>=', $now->copy()->subWeeks((int) config('store_status.selling_weekday_window_weeks'))->subDay())
            ->pluck('created_at')
            ->map(fn ($value) => Carbon::parse($value, 'UTC'));

        $weekdays = SellingDays::weekdays($saleTimes, $now, $timezone);

        return SellingDays::missedSince($lastSale, $weekdays, $now, $timezone) >= $quietAfter;
    }

    private function sales(Store $store, CarbonInterface $now): Builder
    {
        $this->oldestStoreByOwner[$store->user_id] ??= Store::withTrashed()
            ->where('user_id', $store->user_id)
            ->orderBy('created_at')
            ->orderBy('id')
            ->value('id');

        return $this->sales->salesQuery($store, $this->oldestStoreByOwner[$store->user_id] === $store->id)->where('created_at', '<=', $now);
    }
}
