"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { decisionPhrase, decisionStatusLabel } from "@/lib/catalog-decision-copy";
import type { CatalogRecentDecision } from "@/lib/types/admin-catalog";
import { formatDateSafe } from "@/lib/utils/date-utils";

interface DecisionEntryProps {
  entry: CatalogRecentDecision;
  canUndo: boolean;
  busy: boolean;
  onUndo: (entry: CatalogRecentDecision) => void;
}

export function DecisionEntry({ entry, canUndo, busy, onUndo }: DecisionEntryProps) {
  const [open, setOpen] = useState(false);
  const phrase = decisionPhrase(entry);
  const reverted = entry.status === "reverted";

  return (
    <li className={`flex flex-wrap items-start justify-between gap-3 p-4 ${reverted ? "opacity-60" : ""}`}>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-bold text-slate-900 dark:text-white">{phrase}</p>
          <Badge variant="outline" className={entry.status === "partly_reverted" ? "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-300" : ""}>
            {decisionStatusLabel(entry.status)}
          </Badge>
        </div>
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {entry.summary.items.map((item) => item.label).join(", ")}
          {entry.summary.more > 0 && ` +${entry.summary.more} more`}
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {entry.actor_name ?? "Unknown user"} · {formatDateSafe(entry.created_at, "dd/MM/yyyy HH:mm", "Unknown time")}
          {entry.reverted_at && ` · Undone ${formatDateSafe(entry.reverted_at, "dd/MM/yyyy HH:mm", "")}`}
        </p>
      </div>
      {canUndo && entry.can_undo && (
        <>
          <Button size="sm" variant="outline" disabled={busy} aria-label={`Undo: ${phrase}`} onClick={() => setOpen(true)}>
            Undo
          </Button>
          <ConfirmDialog
            open={open}
            onOpenChange={setOpen}
            title="Undo this change?"
            description={`${phrase}. Everything in this change goes back to how it was.`}
            confirmLabel="Undo"
            onConfirm={() => onUndo(entry)}
          />
        </>
      )}
    </li>
  );
}
