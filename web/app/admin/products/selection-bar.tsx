"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { MergeDialog } from "./merge-dialog";
import { useCatalogActions } from "./use-catalog-actions";

interface SelectionBarProps {
  selected: ReadonlyMap<string, string>;
  onClear: () => void;
}

export function SelectionBar({ selected, onClear }: SelectionBarProps) {
  const actions = useCatalogActions();
  const [merging, setMerging] = useState(false);
  const [first, second] = [...selected.entries()];
  if (selected.size === 0) return null;

  return (
    <div role="region" aria-label="Selection" className="flex flex-wrap items-center justify-between gap-3 border-b border-emerald-200 bg-emerald-50 px-4 py-3 dark:border-emerald-900 dark:bg-emerald-950">
      <p className="text-sm font-semibold text-emerald-900 dark:text-emerald-200">
        {selected.size} selected{selected.size !== 2 ? " · select exactly two to merge" : ""}
      </p>
      <div className="flex gap-2">
        <Button size="sm" variant="outline" disabled={actions.busy} onClick={onClear}>
          Clear selection
        </Button>
        <Button size="sm" disabled={selected.size !== 2 || actions.busy} onClick={() => setMerging(true)}>
          Merge families
        </Button>
      </div>
      {merging && first && second && (
        <MergeDialog
          open
          onOpenChange={(open) => !open && setMerging(false)}
          noun="families"
          first={{ id: first[0], label: first[1] }}
          second={{ id: second[0], label: second[1] }}
          onConfirm={(survivorId, absorbedId) => {
            void actions.merge({ target: "families", survivorId, absorbedId }).then((merged) => merged && onClear());
          }}
        />
      )}
    </div>
  );
}
