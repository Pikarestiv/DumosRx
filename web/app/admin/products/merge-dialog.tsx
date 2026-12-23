"use client";

import { useState } from "react";
import { ArrowLeftRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export interface MergeSide {
  id: string;
  label: string;
}

interface MergeDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  noun: "families" | "variants";
  first: MergeSide;
  second: MergeSide;
  onConfirm: (survivorId: string, absorbedId: string) => void;
}

export function MergeDialog({ open, onOpenChange, noun, first, second, onConfirm }: MergeDialogProps) {
  const [swapped, setSwapped] = useState(false);
  const survivor = swapped ? second : first;
  const absorbed = swapped ? first : second;
  const moves = noun === "families" ? "its variants and store links" : "its store links";

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setSwapped(false);
        onOpenChange(next);
      }}
    >
      <DialogContent className="bg-background/95 backdrop-blur-sm border shadow-sm">
        <DialogHeader>
          <DialogTitle>Merge {noun}?</DialogTitle>
          <DialogDescription>
            {survivor.label} will be kept. {absorbed.label} will be merged into it: {moves} move to {survivor.label}, and{" "}
            {absorbed.label} is hidden from the catalog. You can undo this right after.
          </DialogDescription>
        </DialogHeader>
        <dl className="grid grid-cols-2 gap-3 text-sm">
          <div>
            <dt className="text-xs font-bold uppercase tracking-widest text-slate-500">Kept</dt>
            <dd className="font-semibold text-slate-900 dark:text-white">{survivor.label}</dd>
          </div>
          <div>
            <dt className="text-xs font-bold uppercase tracking-widest text-slate-500">Merged away</dt>
            <dd className="font-semibold text-slate-900 dark:text-white">{absorbed.label}</dd>
          </div>
        </dl>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => setSwapped((value) => !value)}>
            <ArrowLeftRight className="mr-1 h-4 w-4" />
            Swap which one is kept
          </Button>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            onClick={() => {
              onConfirm(survivor.id, absorbed.id);
              setSwapped(false);
              onOpenChange(false);
            }}
          >
            Merge {noun}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
