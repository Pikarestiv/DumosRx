"use client";

import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getStockBatchesForProductDetails } from "@/lib/db/queries/inventory";
import { queryKeys } from "@/lib/query-keys";
import { useStore } from "@/lib/context/store-context";
import { formatCurrency as formatCurrencyWithCode } from "@/lib/utils";
import { CostBreakdownDialog } from "@/components/products/batch-cost/cost-breakdown-dialog";
import { AddProductDialog } from "@/components/products/add-product-dialog";
import { useAddProduct } from "@/components/products/use-add-product";
import { transformProduct, type Product as ProductViewModel } from "@/components/products/types";
import { isSoldOut, lastReceivedBatch } from "@/lib/utils/batch-cost-breakdown";
import type { ProductWithDetails } from "@/lib/types/product";

const AUDIT_PRICE_EDIT_NOTICE =
  "Price changes made here are saved immediately and permanently. Discarding or restarting this count does not undo them.";
const AUDIT_PRICE_SAVED_SUFFIX =
  "Saved immediately and permanently; Discarding this count does not undo it.";

interface AuditPriceModalsProps {
  costProductId: string | null;
  onCloseCostModal: () => void;
  sellingProductId: string | null;
  onCloseSellingModal: () => void;
  onSwitchCostToSelling: (productId: string) => void;
  rawProducts?: ProductWithDetails[];
  canViewCost: boolean;
  canEditCost: boolean;
}

export function AuditPriceModals({
  costProductId,
  onCloseCostModal,
  sellingProductId,
  onCloseSellingModal,
  onSwitchCostToSelling,
  rawProducts = [],
  canViewCost,
  canEditCost,
}: AuditPriceModalsProps) {
  const queryClient = useQueryClient();
  const { storeProfile } = useStore();
  const formatPrice = (amount: number) =>
    formatCurrencyWithCode(amount, storeProfile?.currency);

  const resolveProduct = useMemo(() => {
    const rawMap = new Map(rawProducts.map((p) => [p.id, p]));
    return (id: string | null): ProductViewModel | null => {
      if (!id) return null;
      const raw = rawMap.get(id);
      return raw ? transformProduct(raw) : null;
    };
  }, [rawProducts]);

  const costProduct = resolveProduct(costProductId);
  const resolvedSelling = resolveProduct(sellingProductId);
  const [sellingSnapshot, setSellingSnapshot] = useState<ProductViewModel | null>(null);
  if ((sellingSnapshot?.id ?? null) !== (resolvedSelling?.id ?? null)) {
    setSellingSnapshot(resolvedSelling);
  }
  const sellingProduct = sellingSnapshot?.id === resolvedSelling?.id ? sellingSnapshot : resolvedSelling;

  const { data: batches } = useQuery({
    ...queryKeys.products.batches(costProductId ?? ""),
    queryFn: () => getStockBatchesForProductDetails(costProductId!),
    enabled: Boolean(costProductId),
  });

  const { handleAddProduct, isSaving } = useAddProduct({
    refetch: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.products.withDetails().queryKey,
      });
    },
    setShowAddDialog: (open) => {
      if (!open) onCloseSellingModal();
    },
    savedToastSuffix: AUDIT_PRICE_SAVED_SUFFIX,
  });

  const activeBatches = batches ? batches.filter((b) => !isSoldOut(b)) : [];
  const defaultEditBatchId = canEditCost
    ? (lastReceivedBatch(activeBatches)?.id ?? activeBatches[0]?.id ?? batches?.[0]?.id ?? null)
    : null;

  return (
    <>
      {costProduct && batches && (
        <CostBreakdownDialog
          key={`${costProduct.id}-${defaultEditBatchId ?? "list"}`}
          open
          onOpenChange={(open) => {
            if (!open) onCloseCostModal();
          }}
          productName={costProduct.name}
          batches={batches}
          sellingPrice={costProduct.sellingPrice}
          formatPrice={formatPrice}
          canEdit={canEditCost}
          canViewCost={canViewCost}
          canSeeQuantities
          initialEditBatchId={defaultEditBatchId}
          onChangeSellingPrice={() => onSwitchCostToSelling(costProduct.id)}
          notice={AUDIT_PRICE_EDIT_NOTICE}
          savedToastSuffix={AUDIT_PRICE_SAVED_SUFFIX}
        />
      )}

      <AddProductDialog
        open={Boolean(sellingProduct)}
        onOpenChange={(open) => {
          if (!open) onCloseSellingModal();
        }}
        onAddProduct={handleAddProduct}
        editingProduct={sellingProduct}
        initialFocusField="sellingPrice"
        notice={AUDIT_PRICE_EDIT_NOTICE}
        isSubmitting={isSaving}
      />
    </>
  );
}
