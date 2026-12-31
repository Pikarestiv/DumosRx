"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import type { CatalogFamilyDetail } from "@/lib/types/admin-catalog";
import { useCatalogActions } from "./use-catalog-actions";

interface PanelBannerProps {
  detail: CatalogFamilyDetail;
  name: string;
  canManage: boolean;
  onOpenFamily: (id: string) => void;
}

const MERGED_STYLE = "rounded-2xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200";
const ARCHIVED_STYLE = "rounded-2xl border border-slate-300 bg-slate-50 p-3 text-sm text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200";

export function PanelBanner({ detail, name, canManage, onOpenFamily }: PanelBannerProps) {
  const actions = useCatalogActions();
  const [confirming, setConfirming] = useState(false);
  const survivorId = detail.merged_into_id ? (detail.survivor_id ?? detail.merged_into_id) : null;
  const decisionId = survivorId ? detail.merge_decision_id : detail.archive_decision_id;
  const verb = survivorId ? "Undo merge" : "Unarchive";
  if (!survivorId && detail.status !== "archived") return null;

  return (
    <div role="status" className={`flex flex-wrap items-center justify-between gap-2 ${survivorId ? MERGED_STYLE : ARCHIVED_STYLE}`}>
      <p>
        {survivorId ? "This family was merged into another one. " : "This family is archived and hidden from the active catalog."}
        {survivorId && (
          <Button variant="link" className="h-auto p-0" onClick={() => onOpenFamily(survivorId)}>
            Open the surviving family
          </Button>
        )}
      </p>
      {canManage && decisionId && (
        <>
          <Button size="sm" variant="outline" disabled={actions.busy} onClick={() => setConfirming(true)}>
            {verb}
          </Button>
          <ConfirmDialog
            open={confirming}
            onOpenChange={setConfirming}
            title={survivorId ? `Undo this merge of ${name}?` : `Unarchive ${name}?`}
            description={survivorId ? "The merged family and its variants return to where they were." : "It will appear in the active catalog again."}
            confirmLabel={verb}
            variant="default"
            onConfirm={() => void actions.revert(decisionId, survivorId ? "Merge undone" : "Unarchived")}
          />
        </>
      )}
    </div>
  );
}
