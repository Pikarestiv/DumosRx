"use client";

import { useState } from "react";
import { Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import type { CatalogVariant } from "@/lib/types/admin-catalog";
import { useCatalogActions } from "./use-catalog-actions";

interface VariantRowActionsProps {
  variant: CatalogVariant;
  label: string;
  onEdit: (variant: CatalogVariant) => void;
}

export function VariantRowActions({ variant, label, onEdit }: VariantRowActionsProps) {
  const actions = useCatalogActions();
  const [confirming, setConfirming] = useState(false);
  const archived = variant.status === "archived";
  const restoreId = archived ? variant.archive_decision_id : null;
  const verb = archived ? "Unarchive" : "Archive";

  return (
    <div className="flex items-center justify-end gap-1">
      <Button size="icon" variant="ghost" disabled={actions.busy} aria-label={`Edit variant ${label}`} onClick={() => onEdit(variant)}>
        <Pencil className="h-4 w-4" />
      </Button>
      {(!archived || restoreId) && (
        <Button size="sm" variant="ghost" disabled={actions.busy} aria-label={`${verb} variant ${label}`} onClick={() => setConfirming(true)}>
          {verb}
        </Button>
      )}
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`${verb} variant ${label}?`}
        description={archived ? "It will appear in the active catalog again." : "It will be hidden from the active catalog. You can undo this right after."}
        confirmLabel={verb}
        variant="default"
        onConfirm={() =>
          void (restoreId ? actions.revert(restoreId, "Unarchived") : actions.archive({ target: "variants", id: variant.id }))
        }
      />
    </div>
  );
}
