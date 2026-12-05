import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { getProductsWithDetails } from "@/lib/db/queries/products";
import { queryKeys } from "@/lib/query-keys";
import {
  shouldRebuildAuditSheet,
  toAuditItem,
  reconcileAuditDraftWithCatalog,
} from "@/components/stock-batch/audit-derivations";
import {
  computeAuditSyncSummary,
  rebaseCountsEnteredDuringSync,
  snapshotCatalogQuantities,
  type AuditSyncSummary,
} from "@/components/stock-batch/audit-sync-diff";
import { useStockAuditDraftStore } from "./use-stock-audit-draft";
import { usePreAuditSync } from "./use-pre-audit-sync";

export function useAuditSheetSource() {
  const items = useStockAuditDraftStore((state) => state.items);
  const setItems = useStockAuditDraftStore((state) => state.setItems);
  const draftRestored = useStockAuditDraftStore(
    (state) => state.activeStoreId === null || state.loadedStoreId === state.activeStoreId,
  );

  const { data: catalog, isLoading } = useQuery({
    ...queryKeys.products.withDetails(),
    queryFn: () => getProductsWithDetails(),
  });
  const rawProducts = useMemo(() => catalog?.filter((product) => product.track_stock !== 0), [catalog]);

  const presync = usePreAuditSync();
  const preSyncSnapshotRef = useRef<Map<string, { name: string; qty: number }> | null>(null);
  const countedDuringSyncRef = useRef<Set<string>>(new Set());
  const settledSyncReportedRef = useRef(false);
  const [syncSummary, setSyncSummary] = useState<AuditSyncSummary | null>(null);

  if (presync.state === "syncing") {
    settledSyncReportedRef.current = false;
    if (!preSyncSnapshotRef.current && rawProducts) {
      preSyncSnapshotRef.current = snapshotCatalogQuantities(rawProducts);
    }
  }

  const recordCountDuringSync = useCallback(
    (productId: string) => {
      if (presync.state === "syncing") {
        countedDuringSyncRef.current.add(productId);
      }
    },
    [presync.state],
  );

  const dismissSyncSummary = useCallback(() => setSyncSummary(null), []);

  useEffect(() => {
    if (draftRestored && rawProducts && shouldRebuildAuditSheet(items)) {
      setItems(rawProducts.map(toAuditItem));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rawProducts, items.length, draftRestored]);

  useEffect(() => {
    if (!draftRestored || !rawProducts || rawProducts.length === 0) return;
    setItems((prev) => reconcileAuditDraftWithCatalog(prev, rawProducts));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rawProducts, draftRestored]);

  useEffect(() => {
    if (presync.state !== "ready" || !rawProducts || settledSyncReportedRef.current) return;
    settledSyncReportedRef.current = true;

    if (countedDuringSyncRef.current.size > 0) {
      const pendingIds = new Set(countedDuringSyncRef.current);
      countedDuringSyncRef.current.clear();
      setItems((prev) => rebaseCountsEnteredDuringSync(prev, rawProducts, pendingIds));
    }

    if (presync.didRunCloudSync) {
      const baseline = preSyncSnapshotRef.current ?? snapshotCatalogQuantities(rawProducts);
      setSyncSummary(computeAuditSyncSummary(baseline, rawProducts));
      preSyncSnapshotRef.current = null;
    }
  }, [presync.state, presync.didRunCloudSync, rawProducts, setItems]);

  return {
    isLoading: isLoading || !draftRestored,
    presync,
    rawProducts: rawProducts ?? [],
    syncSummary,
    dismissSyncSummary,
    recordCountDuringSync,
  };
}
