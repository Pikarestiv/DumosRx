"use client";

import { useMemo } from "react";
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
import type { AuditItem } from "./stock-audits";

interface AuditPriceModalsProps {
  costProductId: string | null;
  onCloseCostModal: () => void;
  sellingProductId: string | null;
  onCloseSellingModal: () => void;
  onSwitchCostToSelling: (productId: string) => void;
  rawProducts?: ProductWithDetails[];
  items: AuditItem[];
  canViewCost: boolean;
  canEditCost: boolean;
}

function fallbackProductModel(item: AuditItem): ProductViewModel {
  return {
    id: item.id,
    name: item.name,
    genericName: "",
    category: item.category || "Uncategorized",
    categoryId: null,
    categoryName: item.category || null,
    nafdacNumber: "",
    strength: "",
    dosageForm: "",
    manufacturer: "",
    costPrice: item.costPrice ?? 0,
    sellingPrice: item.sellingPrice ?? 0,
    stockQuantity: item.systemQty,
    reorderLevel: 0,
    expiryDate: "",
    batchNumber: item.batchNumbers?.[0] ?? "",
    barcode: item.barcode ?? "",
    baseUnit: item.baseUnit || "Unit",
    bulkUnit: item.bulkUnit || "",
    unitsPerBulk: item.unitsPerBulk || 1,
    status: item.systemQty > 0 ? "active" : "out_of_stock",
    showOnline: false,
    requiresPrescription: false,
    isControlled: false,
    lastAuditedAt: item.lastAuditedAt ?? null,
    location: item.locations?.join(", ") ?? "",
  };
}

export function AuditPriceModals({
  costProductId,
  onCloseCostModal,
  sellingProductId,
  onCloseSellingModal,
  onSwitchCostToSelling,
  rawProducts = [],
  items,
  canViewCost,
  canEditCost,
}: AuditPriceModalsProps) {
  const queryClient = useQueryClient();
  const { storeProfile } = useStore();
  const formatPrice = (amount: number) =>
    formatCurrencyWithCode(amount, storeProfile?.currency);

  const resolveProduct = useMemo(() => {
    const rawMap = new Map(rawProducts.map((p) => [p.id, p]));
    const itemMap = new Map(items.map((i) => [i.id, i]));
    return (id: string | null): ProductViewModel | null => {
      if (!id) return null;
      const raw = rawMap.get(id);
      if (raw) return transformProduct(raw);
      const auditItem = itemMap.get(id);
      return auditItem ? fallbackProductModel(auditItem) : null;
    };
  }, [rawProducts, items]);

  const costProduct = resolveProduct(costProductId);
  const sellingProduct = resolveProduct(sellingProductId);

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
        isSubmitting={isSaving}
      />
    </>
  );
}
