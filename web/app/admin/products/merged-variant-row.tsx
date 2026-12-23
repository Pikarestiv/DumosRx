"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import type { CatalogMergedVariant } from "@/lib/types/admin-catalog";
import { useCatalogActions } from "./use-catalog-actions";

export function MergedVariantRow({ entry }: { entry: CatalogMergedVariant }) {
  const actions = useCatalogActions();
  const [confirming, setConfirming] = useState(false);
  const label = entry.pack_size ?? "Variant";
  if (!entry.merge_decision_id) return null;
  const decisionId = entry.merge_decision_id;

  return (
    <li className="flex items-center justify-between gap-2 rounded-2xl border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200">
      <span>{label} was merged into another variant</span>
      <Button size="sm" variant="outline" disabled={actions.busy} aria-label={`Undo merge of variant ${label}`} onClick={() => setConfirming(true)}>
        Undo merge
      </Button>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`Undo merge of variant ${label}?`}
        description="The merged variant returns to this family's variants."
        confirmLabel="Undo merge"
        variant="default"
        onConfirm={() => void actions.revert(decisionId, "Merge undone")}
      />
    </li>
  );
}
