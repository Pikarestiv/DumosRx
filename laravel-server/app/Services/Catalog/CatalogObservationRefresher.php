<?php

namespace App\Services\Catalog;

use App\Models\Catalog\CatalogObservation;
use App\Models\Catalog\CatalogRefreshState;
use Carbon\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Throwable;

class CatalogObservationRefresher
{
    public const CHUNK = 1000;

    private const IDENTITY = ['name', 'generic_name', 'strength', 'dosage_form', 'pack_size', 'barcode', 'nafdac_number', 'manufacturer'];

    private const UPDATE_COLUMNS = [...self::IDENTITY, 'fingerprint', 'removed_at', 'observed_at'];

    public function __construct(private readonly CatalogMatchService $matcher) {}

    public function refresh(bool $reconcile = false): RefreshStats
    {
        $stats = new RefreshStats;

        DB::table('stores')->select('id', 'deleted_at')->chunkById(500, function ($stores) use ($reconcile, $stats) {
            foreach ($stores as $store) {
                $stats->stores++;
                try {
                    $this->refreshStore($store->id, $store->deleted_at !== null, $reconcile, $stats);
                } catch (Throwable $e) {
                    $stats->failedStores++;
                    report($e);
                }
            }
        });

        return $stats;
    }

    private function refreshStore(string $storeId, bool $storeDeleted, bool $reconcile, RefreshStats $stats): void
    {
        $now = now();
        $state = CatalogRefreshState::find($storeId);

        if ($storeDeleted) {
            $stats->tombstoned += $this->tombstone(CatalogObservation::where('store_id', $storeId)->whereNull('removed_at'), $now, $stats);

            return;
        }

        $watermark = $reconcile ? null : $state?->watermark_at;
        $maxSeen = null;

        $query = DB::table('products')
            ->select(['id', 'updated_at', 'deleted_at', ...self::IDENTITY])
            ->where('store_id', $storeId)
            ->when($watermark, fn ($q) => $q->where(fn ($w) => $w->where('updated_at', '>=', $watermark->toDateTimeString())->orWhereNull('updated_at')));

        $query->chunkById(self::CHUNK, function ($products) use ($storeId, $now, &$maxSeen, $stats) {
            $stats->upserted += $this->sync($storeId, $products, $now, $stats);
            $max = $products->max('updated_at');
            $maxSeen = $max !== null && ($maxSeen === null || $max > $maxSeen) ? $max : $maxSeen;
        });

        if ($reconcile) {
            $stats->tombstoned += $this->tombstone(
                CatalogObservation::where('store_id', $storeId)->whereNull('removed_at')->whereNotExists(
                    fn ($q) => $q->select(DB::raw(1))->from('products')
                        ->whereColumn('products.id', 'catalog_observations.store_product_id')
                        ->whereColumn('products.store_id', 'catalog_observations.store_id')
                        ->whereNull('products.deleted_at')
                ),
                $now,
                $stats
            );
        }

        $watermarkAt = $maxSeen !== null ? Carbon::parse($maxSeen, 'UTC')->min($now->copy()->utc()) : $state?->watermark_at;
        CatalogRefreshState::updateOrCreate(['store_id' => $storeId], array_filter([
            'watermark_at' => $watermarkAt,
            'last_reconciled_at' => $reconcile ? $now : null,
        ]));
    }

    private function sync(string $storeId, $products, Carbon $now, RefreshStats $stats): int
    {
        $existing = CatalogObservation::where('store_id', $storeId)
            ->whereIn('store_product_id', $products->pluck('id'))
            ->get(['store_product_id', 'fingerprint', 'removed_at'])
            ->keyBy('store_product_id');

        $rows = [];
        foreach ($products as $product) {
            $identity = collect(self::IDENTITY)->mapWithKeys(fn ($c) => [$c => $product->{$c}])->all();
            $fingerprint = CatalogFingerprint::for($identity);
            $current = $existing->get($product->id);
            $removed = $product->deleted_at !== null;

            if ($current && $current->fingerprint === $fingerprint && ($current->removed_at !== null) === $removed) {
                continue;
            }

            $rows[] = [
                'id' => (string) Str::uuid(),
                'store_id' => $storeId,
                'store_product_id' => $product->id,
                ...$identity,
                'fingerprint' => $fingerprint,
                'removed_at' => $removed ? ($current ? ($current->removed_at ?? $now) : $now) : null,
                'observed_at' => $now,
            ];
        }

        if ($rows !== []) {
            $matched = DB::transaction(function () use ($rows, $storeId) {
                CatalogObservation::upsert($rows, ['store_id', 'store_product_id'], self::UPDATE_COLUMNS);

                return $this->match(CatalogObservation::where('store_id', $storeId)->whereIn('store_product_id', array_column($rows, 'store_product_id'))->get());
            });
            array_push($stats->changedObservationIds, ...$matched);
        }

        return count($rows);
    }

    private function tombstone($observations, Carbon $now, RefreshStats $stats): int
    {
        $count = 0;
        foreach (array_chunk($observations->pluck('id')->all(), self::CHUNK) as $ids) {
            [$updated, $matched] = DB::transaction(fn () => [
                CatalogObservation::whereIn('id', $ids)->update(['removed_at' => $now]),
                $this->match(CatalogObservation::whereIn('id', $ids)->get()),
            ]);
            $count += $updated;
            array_push($stats->changedObservationIds, ...$matched);
        }

        return $count;
    }

    /** @return list<string> */
    private function match($observations): array
    {
        return $observations->map(fn (CatalogObservation $o) => $this->matcher->matchObservation($o)->observation_id)->values()->all();
    }
}
