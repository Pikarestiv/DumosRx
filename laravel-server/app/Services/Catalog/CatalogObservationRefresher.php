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

    private const UPDATE_COLUMNS = [...self::IDENTITY, 'fingerprint', 'removed_at', 'observed_at', 'selling_price'];

    public function __construct(private readonly CatalogMatchService $matcher) {}

    public function refresh(bool $reconcile = false): RefreshStats
    {
        $stats = new RefreshStats;
        $cursor = null;
        do {
            $result = $this->refreshBatch($reconcile, $cursor, INF, self::CHUNK, $stats);
            $cursor = $result->nextCursor;
        } while (! $result->done);

        return $stats;
    }

    public function refreshBatch(bool $reconcile, ?array $cursor, float $budgetSeconds, int $chunk = self::CHUNK, ?RefreshStats $stats = null): BatchResult
    {
        $stats ??= new RefreshStats;
        $before = [$stats->stores, $stats->upserted, $stats->tombstoned, $stats->failedStores];
        $cursor ??= ['after_store' => null, 'store' => null, 'after' => null, 'since' => null, 'max_seen' => null];
        $deadline = BatchResult::deadline($budgetSeconds);
        $done = false;

        do {
            if ($cursor['store'] === null) {
                $next = DB::table('stores')->when($cursor['after_store'], fn ($q, $id) => $q->where('id', '>', $id))->orderBy('id')->value('id');
                if ($next === null) {
                    $done = true;
                    break;
                }
                $stats->stores++;
                $cursor = ['after_store' => $cursor['after_store'], 'store' => $next, 'after' => null, 'since' => now()->utc()->format('Y-m-d H:i:s.u'), 'max_seen' => null];
            }
            try {
                $cursor = $this->refreshChunk($cursor, $reconcile, $chunk, $stats);
            } catch (Throwable $e) {
                $stats->failedStores++;
                report($e);
                $cursor = $this->finished($cursor);
            }
        } while (! BatchResult::expired($deadline));

        return new BatchResult(
            $cursor['after_store'] === null ? 0 : DB::table('stores')->where('id', '<=', $cursor['after_store'])->count(),
            DB::table('stores')->count(),
            $cursor,
            $done,
            [
                'stores' => $stats->stores - $before[0],
                'upserted' => $stats->upserted - $before[1],
                'tombstoned' => $stats->tombstoned - $before[2],
                'failed_stores' => $stats->failedStores - $before[3],
            ],
        );
    }

    private function finished(array $cursor): array
    {
        return ['after_store' => $cursor['store'], 'store' => null, 'after' => null, 'since' => null, 'max_seen' => null];
    }

    private function refreshChunk(array $cursor, bool $reconcile, int $chunk, RefreshStats $stats): array
    {
        $storeId = $cursor['store'];
        $now = Carbon::parse($cursor['since'], 'UTC');
        $store = DB::table('stores')->where('id', $storeId)->first(['deleted_at']);

        if ($store === null) {
            return $this->finished($cursor);
        }
        if ($store->deleted_at !== null) {
            $stats->tombstoned += $this->tombstone(CatalogObservation::where('store_id', $storeId)->whereNull('removed_at'), $now, $stats);

            return $this->finished($cursor);
        }

        $state = CatalogRefreshState::find($storeId);
        $watermark = $reconcile ? null : $state?->watermark_at;
        $products = DB::table('products')
            ->select(['id', 'updated_at', 'deleted_at', 'selling_price', ...self::IDENTITY])
            ->where('store_id', $storeId)
            ->when($watermark, fn ($q) => $q->where(fn ($w) => $w->where('updated_at', '>=', $watermark->toDateTimeString())->orWhereNull('updated_at')))
            ->when($cursor['after'], fn ($q, $after) => $q->where('id', '>', $after))
            ->orderBy('id')
            ->limit($chunk)
            ->get();

        $maxSeen = $cursor['max_seen'];
        if ($products->isNotEmpty()) {
            $stats->upserted += $this->sync($storeId, $products, $now, $stats);
            $max = $products->max('updated_at');
            $maxSeen = $max !== null && ($maxSeen === null || $max > $maxSeen) ? $max : $maxSeen;
            if ($products->count() === $chunk) {
                return [...$cursor, 'after' => $products->last()->id, 'max_seen' => $maxSeen];
            }
        }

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

        return $this->finished($cursor);
    }

    private function sync(string $storeId, $products, Carbon $now, RefreshStats $stats): int
    {
        $existing = CatalogObservation::where('store_id', $storeId)
            ->whereIn('store_product_id', $products->pluck('id'))
            ->get(['store_product_id', 'fingerprint', 'removed_at', 'selling_price'])
            ->keyBy('store_product_id');

        $rows = [];
        $priceOnly = [];
        foreach ($products as $product) {
            $identity = collect(self::IDENTITY)->mapWithKeys(fn ($c) => [$c => $product->{$c}])->all();
            $fingerprint = CatalogFingerprint::for($identity);
            $current = $existing->get($product->id);
            $removed = $product->deleted_at !== null;
            $price = $product->selling_price === null ? null : number_format((float) $product->selling_price, 2, '.', '');

            $row = [
                'id' => (string) Str::uuid(),
                'store_id' => $storeId,
                'store_product_id' => $product->id,
                ...$identity,
                'fingerprint' => $fingerprint,
                'removed_at' => $removed ? ($current ? ($current->removed_at ?? $now) : $now) : null,
                'observed_at' => $now,
                'selling_price' => $price,
            ];

            if (! $current || $current->fingerprint !== $fingerprint || ($current->removed_at !== null) !== $removed) {
                $rows[] = $row;
            } elseif ($current->selling_price !== $price) {
                $priceOnly[] = $row;
            }
        }

        if ($priceOnly !== []) {
            CatalogObservation::upsert($priceOnly, ['store_id', 'store_product_id'], ['selling_price']);
        }

        if ($rows !== []) {
            $matched = DB::transaction(function () use ($rows, $storeId) {
                CatalogObservation::upsert($rows, ['store_id', 'store_product_id'], self::UPDATE_COLUMNS);

                return $this->match(CatalogObservation::where('store_id', $storeId)->whereIn('store_product_id', array_column($rows, 'store_product_id'))->get());
            });
            array_push($stats->changedObservationIds, ...$matched);
        }

        return count($rows) + count($priceOnly);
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
