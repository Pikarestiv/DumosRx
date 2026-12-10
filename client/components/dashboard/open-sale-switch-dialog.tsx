"use client";

import { useState } from "react";
import { ResponsiveModal } from "@/components/ui/responsive-modal";
import { Button } from "@/components/ui/button";
import { openSaleSummary } from "@/lib/pos/park-open-sale";
import type { OpenSaleChoice } from "@/lib/hooks/use-guarded-branch-switch";
import { formatCurrency } from "@/lib/utils";

interface OpenSaleSwitchDialogProps {
  open: boolean;
  currentStoreName: string;
  vatPercentage: number;
  currency?: string;
  onChoose: (choice: OpenSaleChoice) => Promise<void>;
  onCancel: () => void;
}

export function OpenSaleSwitchDialog({ open, currentStoreName, vatPercentage, currency, onChoose, onCancel }: OpenSaleSwitchDialogProps) {
  const [busy, setBusy] = useState(false);
  const { itemCount, total } = openSaleSummary(vatPercentage);

  const choose = async (choice: OpenSaleChoice) => {
    setBusy(true);
    try {
      await onChoose(choice);
    } finally {
      setBusy(false);
    }
  };

  return (
    <ResponsiveModal
      open={open}
      onOpenChange={(next) => !next && !busy && onCancel()}
      title="You have a sale in progress"
      description={`${itemCount} ${itemCount === 1 ? "item" : "items"} · ${formatCurrency(total, currency)} at checkout on this device. Switching branch clears checkout, so decide what happens to it first.`}
      className="sm:max-w-md"
    >
      <div className="flex flex-col gap-2 pb-4 sm:pb-0">
        <Button className="h-auto flex-col items-start gap-0.5 py-3 text-left whitespace-normal" disabled={busy} onClick={() => void choose("park")}>
          <span>Hold sale and switch</span>
          <span className="text-xs font-normal opacity-90">
            Find it under Held sales when you switch back to {currentStoreName}.
          </span>
        </Button>
        <Button variant="outline" disabled={busy} onClick={() => void choose("discard")}>
          Discard sale and switch
        </Button>
        <Button variant="ghost" disabled={busy} onClick={onCancel}>
          Cancel, stay on {currentStoreName}
        </Button>
      </div>
    </ResponsiveModal>
  );
}
