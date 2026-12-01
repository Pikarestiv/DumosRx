import { useCallback, useEffect, useMemo, useState } from "react";
import { useHasPermission } from "@/lib/hooks/use-permissions";
import {
  getSiblingBranchExcessForProducts,
  getSupplierPriceInsightsForProducts,
  type BranchRebalanceSuggestion,
  type ProductSupplierPriceInsight,
} from "@/lib/db/queries/po-line-intelligence";
import type { POLineItemDraft } from "./po-item-ledger-table";
import type { TransferStockInitialPrefill } from "@/components/stock-batch/transfer-stock-dialog";

export function usePOLineIntelligence(items: POLineItemDraft[], excludePoId?: string | null) {
  const canViewCost = useHasPermission("view_cost_fields");
  const canTransfer = useHasPermission("request_stock_transfers");
  const [priceInsights, setPriceInsights] = useState<Map<string, ProductSupplierPriceInsight>>(
    () => new Map(),
  );
  const [branchRebalances, setBranchRebalances] = useState<Map<string, BranchRebalanceSuggestion>>(
    () => new Map(),
  );
  const [transferPrefill, setTransferPrefill] = useState<TransferStockInitialPrefill | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  const productIds = useMemo(
    () => Array.from(new Set(items.map((i) => i.product_id).filter(Boolean))),
    [items],
  );
  const idsKey = productIds.join(",");

  useEffect(() => {
    if (productIds.length === 0) return;
    let cancelled = false;
    Promise.all([
      getSupplierPriceInsightsForProducts(productIds, excludePoId),
      getSiblingBranchExcessForProducts(productIds),
    ])
      .then(([prices, rebalances]) => {
        if (cancelled) return;
        setPriceInsights(prices);
        setBranchRebalances(rebalances);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idsKey, excludePoId, refreshTick]);

  const handleRequestTransfer = useCallback(
    (rebalance: BranchRebalanceSuggestion, item: POLineItemDraft) => {
      const requestedBaseUnits =
        Math.max(1, Number(item.bulk_quantity) || 1) *
        Math.max(1, Number(item.units_per_bulk) || 1);
      const suggestedQty = Math.min(rebalance.availableQty, requestedBaseUnits);
      setTransferPrefill({
        sourceStoreId: rebalance.sourceStoreId,
        sourceProductId: rebalance.sourceProductId,
        suggestedQty,
        reason: `Rebalance stock from ${rebalance.sourceStoreName} instead of PO`,
      });
    },
    [],
  );

  return {
    canViewCost,
    canTransfer,
    priceInsights,
    branchRebalances,
    transferPrefill,
    setTransferPrefill,
    handleRequestTransfer,
    refreshIntelligence: () => setRefreshTick((t) => t + 1),
  };
}
