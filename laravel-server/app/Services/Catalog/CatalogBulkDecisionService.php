<?php

namespace App\Services\Catalog;

use App\Models\Catalog\CatalogDecision;
use App\Models\Catalog\CatalogMatch;
use App\Models\Catalog\CatalogObservation;
use App\Models\Catalog\CatalogProduct;
use App\Models\Catalog\CatalogVariant;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Throwable;

class CatalogBulkDecisionService
{
    public const ACTIONS = ['confirm', 'keep_separate', 'ignore', 'new_product'];

    public const MAX_ITEMS = 50;

    public function __construct(
        private readonly CatalogMatchService $matcher,
        private readonly CatalogEntryBuilder $builder,
        private readonly CatalogDecisionApplier $decisions,
    ) {}

    /**
     * @param  list<array{store_id: string, store_product_id: string}>  $items
     * @return array{batch_id: ?string, applied: int, skipped: list<array{store_id: string, store_product_id: string, reason: string}>}
     */
    public function apply(string $action, array $items, ?string $variantId, string $actorId): array
    {
        $observations = $this->observations($items);
        if ($variantId !== null && CatalogSurvivor::variant($variantId) === null) {
            throw new CatalogBulkException('unknown_variant', 'Catalog variant not found.');
        }
        $batchId = (string) Str::uuid();
        $skipped = [];
        $applied = [];

        DB::transaction(function () use ($action, $observations, $variantId, $actorId, $batchId, &$skipped, &$applied) {
            foreach ($observations as $observation) {
                $match = CatalogMatch::find($observation->id);
                $plan = $this->plan($action, $match, $variantId);
                if (is_string($plan)) {
                    $skipped[] = [...$this->keyOf($observation), 'reason' => $plan];

                    continue;
                }
                $target = $this->target($action, $observation, $plan);
                if (is_string($target)) {
                    $skipped[] = [...$this->keyOf($observation), 'reason' => $target];

                    continue;
                }
                $decision = CatalogDecision::create([
                    'type' => $plan['type'],
                    'target' => ['observation' => $this->keyOf($observation), ...$target, 'batch_id' => $batchId],
                    'actor_id' => $actorId,
                ]);
                CatalogAudit::record(match ($action) {
                    'confirm' => 'CATALOG_SAME',
                    'ignore' => 'CATALOG_IGNORE',
                    default => 'CATALOG_NEW_PRODUCT',
                }, $decision, $actorId, $batchId);
                $applied[] = $observation->id;
            }
            $this->matcher->rematch($applied);
        });
        if ($applied !== []) {
            rescue(fn () => CatalogMissingCounts::refresh(), fn (Throwable $e) => CatalogSafeReport::report($e), false);
        }

        return ['batch_id' => $applied === [] ? null : $batchId, 'applied' => count($applied), 'skipped' => $skipped];
    }

    /** @return array{type: string, variant_id?: string}|string */
    private function plan(string $action, ?CatalogMatch $match, ?string $variantId): array|string
    {
        $confidence = $match === null ? 'none' : $match->confidence;
        if ($confidence === 'high') {
            return 'already_grouped';
        }
        if (($match?->differences['decision'] ?? null) === 'ignore') {
            return 'already_ignored';
        }

        if ($action !== 'ignore' && $action !== 'confirm' && ($match?->differences['decision'] ?? null) === 'different') {
            return 'already_separate';
        }

        return match ($action) {
            'ignore' => ['type' => 'ignore'],
            'confirm' => $this->confirmPlan($match, $confidence, $variantId),
            default => ['type' => 'same'],
        };
    }

    /** @return array{type: string, variant_id: string}|string */
    private function confirmPlan(?CatalogMatch $match, string $confidence, ?string $variantId): array|string
    {
        if ($confidence !== 'possible') {
            return 'not_possible';
        }
        if ($variantId !== null) {
            $variant = CatalogSurvivor::variant($variantId);

            return $this->groupable($variant) ? ['type' => 'same', 'variant_id' => $variant->id] : 'no_candidate';
        }
        $candidates = collect($match->differences['candidate_variant_ids'] ?? [])
            ->map(fn ($id) => CatalogSurvivor::variant($id))->filter(fn (?CatalogVariant $v) => $this->groupable($v))
            ->map(fn (CatalogVariant $v) => $v->id)->unique()->values();

        return match ($candidates->count()) {
            0 => 'no_candidate',
            1 => ['type' => 'same', 'variant_id' => $candidates->first()],
            default => 'ambiguous_candidates',
        };
    }

    private function groupable(?CatalogVariant $variant): bool
    {
        return $variant !== null && $variant->status !== 'archived' && CatalogSurvivor::family($variant->catalog_product_id)?->status !== 'archived';
    }

    private function archivedByDecision(CatalogProduct|CatalogVariant $entry): bool
    {
        return $entry->status === 'archived' && $this->decisions->archivedByDecision($entry->id);
    }

    /** @return array<string, mixed>|string */
    private function target(string $action, CatalogObservation $observation, array $plan): array|string
    {
        if ($plan['type'] === 'ignore') {
            return [];
        }
        if ($action === 'confirm') {
            return ['variant_id' => $plan['variant_id']];
        }
        $fields = $observation->attributesToArray();
        $family = $this->builder->family($fields, CatalogIdentityKey::family(CatalogEntryBuilder::familyFields($fields)));
        $familyCreated = $family->wasRecentlyCreated;
        $variant = $this->builder->variant($family, $fields);
        if ($this->archivedByDecision($family) || $this->archivedByDecision($variant)) {
            return 'no_candidate';
        }

        return [
            'variant_id' => $variant->id,
            'created' => array_filter(['family_id' => $familyCreated ? $family->id : null, 'variant_id' => $variant->wasRecentlyCreated ? $variant->id : null]),
        ];
    }

    /**
     * @param  list<array{store_id: string, store_product_id: string}>  $items
     * @return list<CatalogObservation>
     */
    private function observations(array $items): array
    {
        $items = array_map(fn (array $i) => array_map('strtolower', $i), $items);
        if (count($items) > self::MAX_ITEMS || count($items) === 0) {
            throw new CatalogBulkException('invalid_item_count', 'A bulk request must name between 1 and 50 observations.');
        }
        if (collect($items)->unique(fn ($i) => $i['store_id'].'|'.$i['store_product_id'])->count() !== count($items)) {
            throw new CatalogBulkException('duplicate_items', 'Each observation may appear only once.');
        }

        return array_map(function (array $item) {
            $observation = CatalogObservation::where($item)->whereNull('removed_at')->first();

            return $observation ?? throw new CatalogBulkException('unknown_observation', 'Observation not found.');
        }, $items);
    }

    /** @return array{store_id: string, store_product_id: string} */
    private function keyOf(CatalogObservation $observation): array
    {
        return ['store_id' => $observation->store_id, 'store_product_id' => $observation->store_product_id];
    }
}
