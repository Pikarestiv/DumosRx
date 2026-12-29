<?php

namespace App\Services\Admin\StoreStatus;

use App\Models\Store;
use App\Models\StoreStatusSnapshot;
use App\Models\User;
use App\Services\Admin\StoreList\PlanSummary;
use App\Services\SubscriptionService;
use Carbon\CarbonInterface;
use Closure;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

class StoreStatusSnapshotWriter
{
    public function __construct(
        private StoreSyncState $syncState,
        private StoreOperatingStatus $status,
        private SubscriptionService $subscriptions,
    ) {}

    /** @param Closure(self): mixed $refresh */
    public static function afterCommit(Closure $refresh): void
    {
        DB::afterCommit(function () use ($refresh) {
            try {
                $refresh(app(self::class));
            } catch (\Throwable $e) {
                Log::warning('Store status refresh skipped', ['error' => $e->getMessage()]);
            }
        });
    }

    public static function refreshLater(string $storeId): void
    {
        self::afterCommit(function (self $writer) use ($storeId) {
            $store = Store::withTrashed()->find($storeId);

            if ($store !== null) {
                $writer->refresh($store);
            }
        });
    }

    public function refresh(Store $store): StoreStatusSnapshot
    {
        return StoreStatusSnapshot::updateOrCreate(['store_id' => $store->id], $this->snapshotValues($store));
    }

    public function refreshForOwner(User $owner): int
    {
        $stores = Store::withTrashed()->where('user_id', $owner->id)->get();
        $stores->each(fn (Store $store) => $this->refresh($store));

        return $stores->count();
    }

    public function refreshIfDue(string $storeId): bool
    {
        $snapshot = StoreStatusSnapshot::find($storeId);
        $due = $snapshot === null
            || $snapshot->computed_at->lte(now()->subMinutes((int) config('store_status.refresh_throttle_minutes')));

        $store = $due ? Store::withTrashed()->find($storeId) : null;

        if ($store === null) {
            return false;
        }

        $this->refresh($store);

        return true;
    }

    /** @return array<string, mixed> */
    public function snapshotValues(Store $store): array
    {
        $now = now();
        $inputs = $this->syncState->inputs($store);
        $sync = $this->syncState->forStore($store, $inputs);
        $status = $this->status->forStore($store, $inputs, $sync);
        $counts = $sync['counts'];
        $sales = $this->status->salesSince($store, $now->copy()->subDays((int) config('store_status.sales_count_days')));
        $owner = $store->user;
        $plan = $owner ? $this->subscriptions->effectiveSubscriptionWithState($owner) : ['subscription' => null, 'state' => 'none'];

        return [
            'operating_status' => $status['key'],
            'sync_level' => $sync['level'],
            'needs_rank' => $this->needsRank($store, $status['key'], $inputs['contact_at'], $now, $plan),
            'stuck_changes' => $counts['stuck_changes'],
            'attention_devices' => $counts['stuck_devices'] + $counts['red_devices'] + $counts['amber_devices'],
            'sales_30d_count' => $sales['count'],
            'contact_at' => $inputs['contact_at'],
            'last_sale_at' => $status['last_sale_at'] === null ? null : Carbon::parse($status['last_sale_at'])->utc(),
            'computed_at' => $now,
        ] + $this->listColumns($store, $sales['amount'], PlanSummary::from($plan, $owner));
    }

    /**
     * @param  array{name: string, state: string, is_trial: bool, ends_at: ?CarbonInterface}  $plan
     * @return array<string, mixed>
     */
    private function listColumns(Store $store, float $salesAmount, array $plan): array
    {
        if (! StoreStatusListFields::hasListColumns()) {
            return [];
        }

        $products = DB::table('products')->where('store_id', $store->id)->whereNull('deleted_at');

        return [
            'plan_name' => $plan['name'],
            'plan_state' => $plan['state'],
            'plan_ends_at' => $plan['ends_at']?->copy()->utc(),
            'plan_is_trial' => $plan['is_trial'],
            'sales_30d_amount' => $salesAmount,
            'products_count' => (clone $products)->count(),
            'stock_at_cost' => (float) DB::table('stock_batches')
                ->joinSub($products->select('id'), 'live_products', 'live_products.id', '=', 'stock_batches.product_id')
                ->whereNull('stock_batches.deleted_at')
                ->sum(DB::raw('stock_batches.quantity * stock_batches.cost_price')),
        ];
    }

    /** @param array{subscription: ?\App\Models\Subscription, state: string} $plan */
    private function needsRank(Store $store, string $key, ?Carbon $contactAt, CarbonInterface $now, array $plan): int
    {
        $owner = $store->user;
        $lastSeen = $contactAt ?? $store->created_at ?? $now;
        $trialEnd = $plan['state'] === 'trialing' ? $plan['subscription']?->end_date : null;

        $maxAge = $now->copy()->subDays((int) config('store_status.needs_you_max_age_days'));

        return match (true) {
            $store->is_demo || $store->isSuspended() => 4,
            $key === 'sync_failing' => 1,
            $key === 'quiet',
            $plan['state'] === 'in_grace',
            $plan['state'] === 'lapsed' && $owner !== null && $this->lapseStillMatters($owner, $maxAge),
            $key === 'offline' && $lastSeen->gt($maxAge) && $lastSeen->lt($now->copy()->subHours((int) config('store_status.offline_needs_you_after_hours'))) => 2,
            $trialEnd !== null && $trialEnd->lte($now->copy()->addDays((int) config('store_status.trial_ending_within_days'))),
            $key === 'setting_up' && ($store->created_at ?? $now)->lt($now->copy()->subDays((int) config('store_status.setting_up_needs_you_after_days'))) => 3,
            default => 4,
        };
    }

    private function lapseStillMatters(User $owner, CarbonInterface $maxAge): bool
    {
        $lastEnd = $owner->subscriptions()->max('end_date');

        return $owner->subscriptions()->where('is_trial', false)->exists()
            || ($lastEnd !== null && Carbon::parse($lastEnd)->gt($maxAge));
    }
}
