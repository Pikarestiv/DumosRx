<?php

namespace App\Services\Catalog;

use App\Models\Catalog\CatalogDecision;
use App\Models\Catalog\CatalogMatch;
use App\Models\Catalog\CatalogObservation;
use App\Models\Catalog\CatalogVariant;
use Illuminate\Support\Collection;

class CatalogDecisionApplier
{
    private const PLACEMENT_TYPES = ['same', 'different', 'ignore'];

    private ?Collection $preloaded = null;

    /** @var array<string, list<CatalogDecision>> */
    private array $index = [];

    public function preload(): void
    {
        $this->preloaded = $this->active()->get();
        $this->index = [];
        foreach ($this->preloaded as $decision) {
            $keys = array_unique(array_filter(array_map(
                fn ($key) => isset($key['store_id'], $key['store_product_id']) ? $key['store_id'].'|'.$key['store_product_id'] : null,
                [$decision->target['observation'] ?? null, $decision->target['a']['observation'] ?? null, $decision->target['b']['observation'] ?? null],
            )));
            foreach ($keys as $key) {
                $this->index[$key][] = $decision;
            }
        }
    }

    public function forget(): void
    {
        $this->preloaded = null;
        $this->index = [];
    }

    /**
     * @return array{ignored: bool, variant: ?CatalogVariant, forbidden: list<string>}
     */
    public function outcome(CatalogObservation $observation): array
    {
        $key = [(string) $observation->store_id, (string) $observation->store_product_id];
        $placement = null;
        $forbidden = [];

        foreach ($this->decisionsFor($key)->values() as $order => $decision) {
            $target = $decision->target;
            if ($decision->type === 'different') {
                $other = $this->sameKey($target['a']['observation'] ?? null, $key) ? ($target['b'] ?? []) : ($target['a'] ?? []);
                $variantId = $this->variantFor($other);
                if ($variantId !== null) {
                    $forbidden[$variantId] = $order;
                }
            } else {
                $placement = [$decision->type, $order, $target['variant_id'] ?? null];
            }
        }

        if ($placement !== null && $placement[0] === 'ignore') {
            return ['ignored' => true, 'variant' => null, 'forbidden' => []];
        }
        $variant = $placement !== null ? CatalogSurvivor::variant($placement[2]) : null;
        if ($variant !== null && ($forbidden[$variant->id] ?? -1) > $placement[1]) {
            $variant = null;
        }

        return ['ignored' => false, 'variant' => $variant, 'forbidden' => array_keys($forbidden)];
    }

    /**
     * @return list<array{store_id: string, store_product_id: string}>
     */
    public function observationKeys(): array
    {
        return $this->keysOf($this->preloaded ?? $this->active()->get());
    }

    /**
     * @return array{keys: list<array{store_id: string, store_product_id: string}>, last: ?string, count: int}
     */
    public function observationKeysAfter(?string $afterId, int $limit): array
    {
        $page = ($this->preloaded ?? $this->active()->get())->sortBy('id')
            ->filter(fn (CatalogDecision $d) => $afterId === null || strcmp($d->id, $afterId) > 0)->take($limit)->values();

        return ['keys' => $this->keysOf($page), 'last' => $page->last()?->id, 'count' => $page->count()];
    }

    /**
     * @return list<array{store_id: string, store_product_id: string}>
     */
    private function keysOf(Collection $decisions): array
    {
        return $decisions
            ->flatMap(fn (CatalogDecision $d) => [$d->target['observation'] ?? null, $d->target['a']['observation'] ?? null, $d->target['b']['observation'] ?? null])
            ->filter(fn ($key) => isset($key['store_id'], $key['store_product_id']))
            ->unique(fn ($key) => $key['store_id'].'|'.$key['store_product_id'])
            ->values()
            ->all();
    }

    /**
     * @return array<string, true>
     */
    public function referencedIds(): array
    {
        $ids = [];
        CatalogDecision::whereNull('reverted_at')->get(['target'])->each(function (CatalogDecision $decision) use (&$ids) {
            $target = $decision->target;
            array_walk_recursive($target, function ($value) use (&$ids) {
                if (is_string($value)) {
                    $ids[$value] = true;
                }
            });
        });

        return $ids;
    }

    public function archivedByDecision(string $id): bool
    {
        return CatalogDecision::whereNull('reverted_at')->where('type', 'override')
            ->where('target->field', 'status')->where('target->owner_id', $id)->exists();
    }

    private function active()
    {
        return CatalogDecision::whereNull('reverted_at')->whereIn('type', self::PLACEMENT_TYPES)->orderBy('created_at')->orderBy('id');
    }

    private function decisionsFor(array $key): Collection
    {
        $decisions = $this->preloaded !== null ? collect($this->index[$key[0].'|'.$key[1]] ?? []) : $this->active()->where(function ($q) use ($key) {
            foreach (['target->observation', 'target->a->observation', 'target->b->observation'] as $path) {
                $q->orWhere(fn ($w) => $w->where("{$path}->store_id", $key[0])->where("{$path}->store_product_id", $key[1]));
            }
        })->get();

        return $decisions->filter(fn (CatalogDecision $d) => $d->type === 'different'
            ? $this->sameKey($d->target['a']['observation'] ?? null, $key) xor $this->sameKey($d->target['b']['observation'] ?? null, $key)
            : $this->sameKey($d->target['observation'] ?? null, $key));
    }

    private function sameKey(?array $candidate, array $key): bool
    {
        return isset($candidate['store_id'], $candidate['store_product_id'])
            && [(string) $candidate['store_id'], (string) $candidate['store_product_id']] === $key;
    }

    private function variantFor(array $side): ?string
    {
        if (isset($side['variant_id'])) {
            return CatalogSurvivor::variant($side['variant_id'])?->id;
        }
        if (! isset($side['observation']['store_id'], $side['observation']['store_product_id'])) {
            return null;
        }
        $observationId = CatalogObservation::where('store_id', $side['observation']['store_id'])
            ->where('store_product_id', $side['observation']['store_product_id'])
            ->value('id');
        $variantId = $observationId !== null ? CatalogMatch::whereKey($observationId)->value('variant_id') : null;

        return CatalogSurvivor::variant($variantId)?->id;
    }
}
