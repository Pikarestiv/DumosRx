<?php

namespace App\Services\Catalog;

use App\Models\Catalog\CatalogDecision;
use App\Models\User;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

class CatalogRecentDecisions
{
    private const LABELS = 3;

    private const IDS = 50;

    /** @return array{data: list<array<string, mixed>>, meta: array{page: int, per_page: int, total: int, last_page: int}} */
    public function paginate(int $page, int $perPage): array
    {
        $group = 'COALESCE('.DB::getQueryGrammar()->wrap('target->batch_id').', id)';
        $groups = DB::table('catalog_decisions')->selectRaw("{$group} as gkey, max(created_at) as latest")->groupBy('gkey');
        $total = DB::query()->fromSub(clone $groups, 'g')->count();
        $keys = $groups->orderByDesc('latest')->orderByDesc('gkey')->offset(($page - 1) * $perPage)->limit($perPage)->pluck('gkey')->all();
        $decisions = CatalogDecision::whereIn(DB::raw($group), $keys)->orderBy('created_at')->orderBy('id')->get()
            ->groupBy(fn (CatalogDecision $d) => $d->target['batch_id'] ?? $d->id);
        $labels = new CatalogDecisionLabels($decisions->flatMap(fn (Collection $g) => $g->take(self::LABELS))->values());
        $actors = User::whereIn('id', $decisions->flatten()->pluck('actor_id')->filter()->unique()->all())->get(['id', 'first_name', 'last_name'])->keyBy('id');

        return [
            'data' => array_map(fn (string $key) => $this->entry($key, $decisions[$key], $labels, $actors), array_values(array_filter($keys, fn ($k) => isset($decisions[$k])))),
            'meta' => ['page' => $page, 'per_page' => $perPage, 'total' => $total, 'last_page' => max(1, (int) ceil($total / $perPage))],
        ];
    }

    /** @param Collection<int, CatalogDecision> $group */
    private function entry(string $key, Collection $group, CatalogDecisionLabels $labels, Collection $actors): array
    {
        $first = $group->first();
        $batchId = $first->target['batch_id'] ?? null;
        $reverted = $group->whereNotNull('reverted_at');
        $items = $group->take(self::LABELS)->map(fn (CatalogDecision $d) => ['label' => $labels->label($d)])->values()->all();
        $status = $reverted->isEmpty() ? 'active' : ($reverted->count() === $group->count() ? 'reverted' : 'partly_reverted');
        $actor = $actors->get($group->last()->actor_id);

        return [
            'key' => $key,
            'kind' => $batchId === null ? 'single' : 'batch',
            'batch_id' => $batchId,
            'decision_ids' => $group->take(self::IDS)->pluck('id')->all(),
            'action' => $this->action($first),
            'count' => $group->count(),
            'created_at' => $group->max('created_at')->toISOString(),
            'actor_name' => $actor === null ? null : (trim($actor->name) ?: null),
            'status' => $status,
            'reverted_at' => $reverted->max('reverted_at')?->toISOString(),
            'can_undo' => $status !== 'reverted',
            'summary' => ['items' => $items, 'more' => max(0, $group->count() - count($items))],
        ];
    }

    private function action(CatalogDecision $decision): string
    {
        return match ($decision->type) {
            'same' => array_key_exists('created', $decision->target) ? 'keep_separate' : (isset($decision->target['batch_id']) ? 'confirm' : 'same'),
            'override' => ($decision->target['field'] ?? null) === 'status' ? 'archive' : 'override',
            default => $decision->type,
        };
    }
}
