"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import type { CatalogBulkAction, CatalogObservationRef } from "@/lib/types/admin-catalog";
import { useCatalogBulk } from "./use-catalog-bulk";

const SKIP_NOTE = "Rows that can't be changed this way are skipped and listed afterwards.";

const noun = (count: number) => (count === 1 ? "store product" : "store products");

const copy = (action: CatalogBulkAction, count: number) => {
  if (action === "ignore") return { title: `Ignore ${count} selected ${noun(count)}?`, description: `They will leave the review queue and stay out of the catalog. ${SKIP_NOTE}` };
  if (action === "confirm") {
    return {
      title: `Confirm ${count} ${count === 1 ? "match" : "matches"}?`,
      description: `Each store product joins the single catalog entry it was matched with. Rows with several candidates are skipped. ${SKIP_NOTE}`,
    };
  }
  return { title: `Keep ${count} ${noun(count)} as separate ${count === 1 ? "product" : "products"}?`, description: `Each becomes its own catalog product. ${SKIP_NOTE}` };
};

interface BulkSelectionBarProps {
  items: CatalogObservationRef[];
  onClear: () => void;
}

export function BulkSelectionBar({ items, onClear }: BulkSelectionBarProps) {
  const bulk = useCatalogBulk();
  const [action, setAction] = useState<CatalogBulkAction>("confirm");
  const [open, setOpen] = useState(false);
  if (items.length === 0) return null;
  const dialog = copy(action, items.length);
  const ask = (next: CatalogBulkAction) => {
    setAction(next);
    setOpen(true);
  };

  return (
    <div role="region" aria-label="Bulk actions" className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 border-b border-emerald-200 bg-emerald-50 px-4 py-3 dark:border-emerald-900 dark:bg-emerald-950">
      <p aria-live="polite" className="text-sm font-semibold text-emerald-900 dark:text-emerald-200">
        {items.length} selected
      </p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={bulk.busy} onClick={() => ask("confirm")}>
          Confirm selected matches
        </Button>
        <Button size="sm" variant="outline" disabled={bulk.busy} onClick={() => ask("keep_separate")}>
          Keep as separate product
        </Button>
        <Button size="sm" variant="outline" disabled={bulk.busy} onClick={() => ask("ignore")}>
          Ignore selected
        </Button>
        <Button size="sm" variant="ghost" disabled={bulk.busy} onClick={onClear}>
          Clear selection
        </Button>
      </div>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={dialog.title}
        description={dialog.description}
        confirmLabel="Confirm"
        variant="default"
        onConfirm={() => {
          void bulk.apply({ action, items }).then((applied) => applied && onClear());
        }}
      />
    </div>
  );
}
