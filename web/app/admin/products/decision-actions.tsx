"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { buildMatchDecision, type MatchDecisionKind } from "@/lib/catalog-decisions";
import type { CatalogObservationRow } from "@/lib/types/admin-catalog";
import type { CandidateOption } from "./candidate-options";
import { useCatalogActions } from "./use-catalog-actions";

const COPY = new Map<MatchDecisionKind, { title: string; description: string; done: string }>([
  ["same", { title: "Mark as the same product?", description: "This store product will be treated as the same product as the chosen variant.", done: "Marked as the same" }],
  ["different", { title: "Mark as a different product?", description: "This store product will no longer be suggested for the chosen variant.", done: "Marked as different" }],
  ["ignore", { title: "Ignore this store product?", description: "It will leave the review list and stay out of the catalog.", done: "Ignored" }],
]);

interface Pending {
  kind: MatchDecisionKind;
  variantId: string | null;
}

interface DecisionActionsProps {
  row: CatalogObservationRow;
  options: CandidateOption[];
}

export function DecisionActions({ row, options }: DecisionActionsProps) {
  const actions = useCatalogActions();
  const [choosing, setChoosing] = useState<MatchDecisionKind | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [decided, setDecided] = useState(false);
  const label = row.name ?? "store product";

  const start = (kind: MatchDecisionKind) => {
    if (kind === "ignore") return setPending({ kind, variantId: null });
    if (options.length > 1) return setChoosing(kind);
    setPending({ kind, variantId: options[0]?.variantId ?? null });
  };

  const copy = pending ? COPY.get(pending.kind) : undefined;
  const hasCandidate = options.length > 0;
  if (decided) return null;

  return (
    <div className="flex flex-wrap gap-2">
      {hasCandidate && (
        <>
          <Button size="sm" disabled={actions.busy} aria-label={`Same: ${label}`} onClick={() => start("same")}>
            Same
          </Button>
          <Button size="sm" variant="outline" disabled={actions.busy} aria-label={`Different: ${label}`} onClick={() => start("different")}>
            Different
          </Button>
        </>
      )}
      <Button size="sm" variant="ghost" disabled={actions.busy} aria-label={`Ignore: ${label}`} onClick={() => start("ignore")}>
        Ignore
      </Button>

      <Dialog open={choosing !== null} onOpenChange={(open) => !open && setChoosing(null)}>
        <DialogContent className="bg-background/95 backdrop-blur-sm border shadow-sm">
          <DialogHeader>
            <DialogTitle>Choose the variant</DialogTitle>
            <DialogDescription>Which variant is {label} compared with?</DialogDescription>
          </DialogHeader>
          <ul className="space-y-2">
            {options.map((option) => (
              <li key={option.variantId}>
                <Button
                  variant="outline"
                  className="w-full justify-start"
                  onClick={() => {
                    if (choosing) setPending({ kind: choosing, variantId: option.variantId });
                    setChoosing(null);
                  }}
                >
                  {option.label}
                </Button>
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(open) => !open && setPending(null)}
        title={copy?.title ?? ""}
        description={copy?.description ?? ""}
        confirmLabel="Confirm"
        variant="default"
        onConfirm={() => {
          if (!pending || !copy) return;
          void actions.decide(buildMatchDecision(pending.kind, row, pending.variantId), copy.done).then((saved) => saved && setDecided(true));
        }}
      />
    </div>
  );
}
