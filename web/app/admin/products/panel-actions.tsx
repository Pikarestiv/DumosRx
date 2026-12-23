"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import type { CatalogFamilyDetail, CatalogVariant } from "@/lib/types/admin-catalog";
import { MergeDialog, type MergeSide } from "./merge-dialog";
import { MergeIntoPicker } from "./merge-into-picker";
import { variantLabel } from "./panel-variants";
import { useCatalogActions } from "./use-catalog-actions";

interface PanelActionsProps {
  detail: CatalogFamilyDetail;
  name: string;
  selectedVariants: CatalogVariant[];
  onEdit: () => void;
  onMerged: () => void;
}

export function PanelActions({ detail, name, selectedVariants, onEdit, onMerged }: PanelActionsProps) {
  const actions = useCatalogActions();
  const [archiving, setArchiving] = useState(false);
  const [picking, setPicking] = useState(false);
  const [target, setTarget] = useState<MergeSide | null>(null);
  const [mergingVariants, setMergingVariants] = useState(false);
  const mergeable = detail.status === "active";
  const self: MergeSide = { id: detail.id, label: name };
  const [firstVariant, secondVariant] = selectedVariants;

  return (
    <div className="flex flex-wrap gap-2">
      <Button size="sm" disabled={actions.busy} onClick={onEdit}>
        Edit
      </Button>
      {mergeable && (
        <>
          <Button size="sm" variant="outline" disabled={actions.busy} onClick={() => setArchiving(true)}>
            Archive
          </Button>
          <Button size="sm" variant="outline" disabled={actions.busy} onClick={() => setPicking(true)}>
            Merge into another family
          </Button>
        </>
      )}
      {mergeable && detail.variants.length > 1 && (
        <Button size="sm" variant="outline" disabled={selectedVariants.length !== 2 || actions.busy} onClick={() => setMergingVariants(true)}>
          Merge variants
        </Button>
      )}

      <ConfirmDialog
        open={archiving}
        onOpenChange={setArchiving}
        title={`Archive ${name}?`}
        description="It will be hidden from the active catalog. You can undo this right after."
        confirmLabel="Archive"
        onConfirm={() => void actions.archive({ target: "families", id: detail.id })}
      />

      {picking && (
        <MergeIntoPicker
          excludeId={detail.id}
          onClose={() => setPicking(false)}
          onPick={(side) => {
            setPicking(false);
            setTarget(side);
          }}
        />
      )}
      {target && (
        <MergeDialog
          open
          onOpenChange={(open) => !open && setTarget(null)}
          noun="families"
          first={target}
          second={self}
          onConfirm={(survivorId, absorbedId) => {
            void actions.merge({ target: "families", survivorId, absorbedId }).then((merged) => merged && onMerged());
          }}
        />
      )}
      {mergingVariants && firstVariant && secondVariant && (
        <MergeDialog
          open
          onOpenChange={(open) => !open && setMergingVariants(false)}
          noun="variants"
          first={{ id: firstVariant.id, label: variantLabel(firstVariant) }}
          second={{ id: secondVariant.id, label: variantLabel(secondVariant) }}
          onConfirm={(survivorId, absorbedId) => {
            void actions.merge({ target: "variants", survivorId, absorbedId }).then((merged) => merged && onMerged());
          }}
        />
      )}
    </div>
  );
}
