<?php

namespace App\Support;

use Illuminate\Support\Collection;

final class LineNesting
{
    /**
     * Order a flat collection of order or sale lines so each root row is
     * followed immediately by the child lines referencing its `id`.
     *
     * @template T of object
     *
     * @param  Collection<int, T>  $items
     * @return Collection<int, T>
     */
    public static function parentsBeforeChildren(Collection $items): Collection
    {
        $childrenByParent = $items->whereNotNull('parent_line_id')->groupBy('parent_line_id');
        $roots = $items->whereNull('parent_line_id');
        $rootIds = $roots->pluck('id')->flip();
        $ordered = collect();

        foreach ($roots as $root) {
            $ordered->push($root);
            foreach ($childrenByParent->get($root->id, collect()) as $child) {
                $ordered->push($child);
            }
        }

        foreach ($items->whereNotNull('parent_line_id') as $orphan) {
            if (! $rootIds->has($orphan->parent_line_id)) {
                $ordered->push($orphan);
            }
        }

        return $ordered;
    }
}
