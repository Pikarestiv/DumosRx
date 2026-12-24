<?php

namespace App\Services\Catalog;

use App\Models\Catalog\CatalogDecision;
use App\Models\Catalog\CatalogObservation;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Support\Facades\DB;
use Throwable;

class CatalogBatchRevertService
{
    public function __construct(
        private readonly CatalogMatchService $matcher,
        private readonly CatalogCreatedEntries $created,
    ) {}

    /** @return array{batch_id: string, reverted: int, already_reverted: int} */
    public function revert(string $batchId, string $actorId): array
    {
        $result = DB::transaction(function () use ($batchId, $actorId) {
            $all = CatalogDecision::where('target->batch_id', $batchId)->orderByDesc('created_at')->orderByDesc('id')->lockForUpdate()->get();
            if ($all->isEmpty()) {
                throw new ModelNotFoundException;
            }
            $active = $all->whereNull('reverted_at');
            if ($active->isEmpty()) {
                throw new CatalogBulkException('batch_already_reverted', 'This batch has already been reverted.');
            }
            $keys = $all->map(fn (CatalogDecision $d) => $d->target['observation'])->all();
            $observationIds = collect($keys)->map(fn ($key) => CatalogObservation::where($key)->value('id'))->filter()->values()->all();
            foreach ($active as $decision) {
                $decision->update(['reverted_at' => now()]);
                CatalogAudit::record('CATALOG_REVERT', $decision, $actorId, $batchId);
            }
            $this->created->release($all->map(fn (CatalogDecision $d) => $d->target['created'] ?? [])->all(), $observationIds);
            $this->matcher->rematch($observationIds);

            return ['batch_id' => $batchId, 'reverted' => $active->count(), 'already_reverted' => $all->count() - $active->count()];
        });
        rescue(fn () => CatalogMissingCounts::refresh(), fn (Throwable $e) => CatalogSafeReport::report($e), false);

        return $result;
    }
}
