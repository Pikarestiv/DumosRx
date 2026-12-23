<?php

namespace App\Services\Catalog;

use App\Models\ActivityLog;
use App\Models\Catalog\CatalogDecision;
use App\Models\Catalog\CatalogMatch;
use App\Models\Catalog\CatalogObservation;
use App\Models\Catalog\CatalogVariant;
use Illuminate\Support\Facades\DB;
use InvalidArgumentException;

class CatalogDecisionService
{
    public function __construct(
        private readonly CatalogMatchService $matcher,
        private readonly CatalogOverrideService $overrides,
        private readonly CatalogMergeService $merges,
    ) {}

    public function same(array $observationKey, string $variantId, string $actorId): CatalogDecision
    {
        $key = $this->observationKey($observationKey);
        $this->requireVariant($variantId);

        return $this->record('same', 'CATALOG_SAME', $actorId, fn () => [['observation' => $key, 'variant_id' => $variantId], $this->observationIds([$key])]);
    }

    public function different(array $keyA, array $keyOrVariantB, string $actorId): CatalogDecision
    {
        $a = $this->observationKey($keyA);
        if (array_key_exists('variant_id', $keyOrVariantB)) {
            $this->requireVariant((string) $keyOrVariantB['variant_id']);
            $b = ['variant_id' => (string) $keyOrVariantB['variant_id']];
            $keys = [$a];
        } else {
            $b = ['observation' => $this->observationKey($keyOrVariantB)];
            if ($b['observation'] === $a) {
                throw new InvalidArgumentException('An observation cannot be different from itself.');
            }
            $keys = [$a, $b['observation']];
        }

        return $this->record('different', 'CATALOG_DIFFERENT', $actorId, fn () => [['a' => ['observation' => $a], 'b' => $b], $this->observationIds($keys)]);
    }

    public function ignore(array $observationKey, string $actorId): CatalogDecision
    {
        $key = $this->observationKey($observationKey);

        return $this->record('ignore', 'CATALOG_IGNORE', $actorId, fn () => [['observation' => $key], $this->observationIds([$key])]);
    }

    public function override(string $ownerType, string $ownerId, string $field, string $value, string $actorId): CatalogDecision
    {
        return $this->record('override', 'CATALOG_OVERRIDE', $actorId, fn () => [
            $this->overrides->override($ownerType, $ownerId, $field, $value),
            $this->observationsOn($this->overrides->variantIds($ownerType, $ownerId)),
        ]);
    }

    public function archive(string $ownerType, string $ownerId, string $actorId): CatalogDecision
    {
        return $this->record('override', 'CATALOG_ARCHIVE', $actorId, fn () => [$this->overrides->archive($ownerType, $ownerId), []]);
    }

    public function mergeFamilies(string $absorbedId, string $survivorId, string $actorId): CatalogDecision
    {
        return $this->record('merge', 'CATALOG_MERGE_FAMILIES', $actorId, function () use ($absorbedId, $survivorId) {
            [$target, $variantIds] = $this->merges->families($absorbedId, $survivorId);

            return [$target, $this->observationsOn($variantIds)];
        });
    }

    public function mergeVariants(string $absorbedId, string $survivorId, string $actorId): CatalogDecision
    {
        return $this->record('merge', 'CATALOG_MERGE_VARIANTS', $actorId, function () use ($absorbedId, $survivorId) {
            [$target, $variantIds] = $this->merges->variants($absorbedId, $survivorId);

            return [$target, $this->observationsOn($variantIds)];
        });
    }

    public function revert(string $decisionId, string $actorId): CatalogDecision
    {
        $reverted = DB::transaction(function () use ($decisionId, $actorId) {
            $decision = CatalogDecision::whereKey($decisionId)->lockForUpdate()->first();
            if ($decision === null || $decision->reverted_at !== null) {
                throw new InvalidArgumentException('Decision not found or already reverted.');
            }
            $target = $decision->target;
            $observationIds = match ($decision->type) {
                'override' => $this->revertOverride($decision),
                'merge' => $this->observationsOn($this->merges->undo($target)),
                default => $this->observationIds(array_values(array_filter([
                    $target['observation'] ?? null, $target['a']['observation'] ?? null, $target['b']['observation'] ?? null,
                ]))),
            };
            $decision->update(['reverted_at' => now()]);
            $this->log('CATALOG_REVERT', $decision, $actorId);
            $this->rematch($observationIds);

            return $decision;
        });
        CatalogMissingCounts::refresh();

        return $reverted;
    }

    /** @param callable(): array{0: array<string, mixed>, 1: list<string>} $apply */
    private function record(string $type, string $action, string $actorId, callable $apply): CatalogDecision
    {
        $decision = DB::transaction(function () use ($type, $action, $actorId, $apply) {
            [$target, $observationIds] = $apply();
            $decision = CatalogDecision::create(['type' => $type, 'target' => $target, 'actor_id' => $actorId]);
            $this->log($action, $decision, $actorId);
            $this->rematch($observationIds);

            return $decision;
        });
        CatalogMissingCounts::refresh();

        return $decision;
    }

    /** @return list<string> */
    private function revertOverride(CatalogDecision $decision): array
    {
        $this->overrides->undo($decision);
        $target = $decision->target;

        return $target['field'] === 'status' ? [] : $this->observationsOn($this->overrides->variantIds($target['owner_type'], $target['owner_id']));
    }

    private function log(string $action, CatalogDecision $decision, string $actorId): void
    {
        ActivityLog::create([
            'user_id' => $actorId,
            'action' => $action,
            'description' => 'Catalog decision '.$decision->type,
            'properties' => ['decision_id' => $decision->id, 'type' => $decision->type],
        ]);
    }

    /** @param list<string> $observationIds */
    private function rematch(array $observationIds): void
    {
        foreach ($observationIds as $id) {
            $observation = CatalogObservation::find($id);
            if ($observation !== null) {
                $this->matcher->matchObservation($observation);
            }
        }
    }

    /** @return array{store_id: string, store_product_id: string} */
    private function observationKey(array $key): array
    {
        if (! isset($key['store_id'], $key['store_product_id'])) {
            throw new InvalidArgumentException('An observation key needs store_id and store_product_id.');
        }
        $key = ['store_id' => (string) $key['store_id'], 'store_product_id' => (string) $key['store_product_id']];
        if (! CatalogObservation::where($key)->exists()) {
            throw new InvalidArgumentException('Observation not found.');
        }

        return $key;
    }

    private function requireVariant(string $variantId): void
    {
        if (! CatalogVariant::whereKey($variantId)->exists()) {
            throw new InvalidArgumentException('Catalog variant not found.');
        }
    }

    /** @return list<string> */
    private function observationIds(array $keys): array
    {
        return array_values(array_filter(array_map(fn (array $key) => CatalogObservation::where($key)->value('id'), $keys)));
    }

    /** @param list<string> $variantIds */
    private function observationsOn(array $variantIds): array
    {
        return CatalogMatch::whereIn('variant_id', $variantIds)->orderBy('observation_id')->pluck('observation_id')->all();
    }
}
