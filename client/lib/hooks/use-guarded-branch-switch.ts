"use client";

import { useState } from "react";
import { toast } from "sonner";
import { usePOSCartStore, clearPOSCartContents } from "@/lib/hooks/use-pos-cart-store";
import { hasActiveStockAuditCount } from "@/lib/hooks/use-stock-audit-draft";
import { hasActiveStockAdjustmentDraft } from "@/lib/hooks/use-stock-adjustment-draft";
import { parkOpenSale } from "@/lib/pos/park-open-sale";

interface Params {
  currentStoreId: string | null | undefined;
  currentStoreName: string;
  stores: { id: string; name?: string | null }[];
  vatPercentage: number;
  onSwitchStore: (storeId: string) => void;
}

export type OpenSaleChoice = "park" | "discard";

export function useGuardedBranchSwitch({ currentStoreId, currentStoreName, stores, vatPercentage, onSwitchStore }: Params) {
  const [auditTarget, setAuditTarget] = useState<string | null>(null);
  const [saleTarget, setSaleTarget] = useState<string | null>(null);
  const hasActiveAudit = hasActiveStockAuditCount(currentStoreId ?? undefined);
  const hasActiveAdjustment = hasActiveStockAdjustmentDraft(currentStoreId ?? undefined);
  const nameOf = (id: string) => stores.find((store) => store.id === id)?.name || "that branch";

  const continueSwitch = (target: string) => {
    if (usePOSCartStore.getState().cart.length > 0) {
      setSaleTarget(target);
      return;
    }
    onSwitchStore(target);
  };

  const requestSwitch = (target: string) => {
    if (target === currentStoreId) return;
    if (hasActiveAudit || hasActiveAdjustment) {
      setAuditTarget(target);
      return;
    }
    continueSwitch(target);
  };

  const confirmAudit = () => {
    const target = auditTarget;
    setAuditTarget(null);
    if (target) continueSwitch(target);
  };

  const resolveOpenSale = async (choice: OpenSaleChoice) => {
    const target = saleTarget;
    if (!target) return;
    try {
      if (choice === "park") await parkOpenSale(vatPercentage);
      else clearPOSCartContents();
    } catch (error) {
      console.error(error);
      toast.error("Couldn't hold the sale, so the branch wasn't switched.");
      return;
    }
    setSaleTarget(null);
    onSwitchStore(target);
    toast.success(`Now working as ${nameOf(target)}.`, {
      description:
        choice === "park"
          ? `Your sale is held at ${currentStoreName}. Find it under Held sales when you switch back to ${currentStoreName}.`
          : "The sale was discarded.",
    });
  };

  return {
    hasActiveAudit,
    hasActiveAdjustment,
    requestSwitch,
    auditReminderOpen: auditTarget !== null,
    closeAuditReminder: () => setAuditTarget(null),
    confirmAudit,
    saleTarget,
    cancelOpenSale: () => setSaleTarget(null),
    resolveOpenSale,
  };
}
