"use client";

import { useMemo, useState } from "react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useQuery } from "@tanstack/react-query";
import { getStockOverviewData } from "@/lib/db/queries/inventory";
import { getProductsWithDetails } from "@/lib/db/queries/products";
import { useStockBatchStats } from "@/lib/hooks/use-stock-batch-stats";
import { useStore } from "@/lib/context/store-context";
import { NeedsAttention } from "./needs-attention";
import { FastMovers } from "./fast-movers";
import { StockCapitalInsights } from "./stock-capital-insights";
import { queryKeys } from "@/lib/query-keys";
import { ResponsiveDetailPanel } from "@/components/ui/responsive-detail-panel";
import { CatalogDetailPanel } from "@/components/products/catalog-detail-panel";
import { AddProductDialog } from "@/components/products/add-product-dialog";
import { useAddProduct } from "@/components/products/use-add-product";
import { transformProduct, type Product } from "@/components/products/types";

interface StockItem {
  id: string;
  product_id: string;
  product_name: string;
  batch_number?: string;
  quantity: number;
  reorder_level?: number;
  unit_price: number;
  unit_cost: number;
  expiry_date?: string;
  status: "healthy" | "low" | "critical" | "overstock";
  barcode?: string;
  base_unit?: string;
}

export function StockOverview() {
  const { storeProfile: _storeProfile } = useStore();
  const [selectedDetail, setSelectedDetail] = useState<{
    productId: string;
    tab: string;
    highlightBatchId?: string | null;
  } | null>(null);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [editingFocusField, setEditingFocusField] = useState<"name" | "sellingPrice" | undefined>(undefined);
  const [showEditDialog, setShowEditDialog] = useState(false);

  // Shared stats hook: single source of truth for all stat cards
  const stats = useStockBatchStats();

  // Stock list: read aggregated batch details
  const { data: stockDataRaw, isLoading: stockLoading, refetch: refetchStock } = useQuery({
    ...queryKeys.stockBatches.overview(),
    queryFn: () => getStockOverviewData(),
  });
  const { data: rawProducts, refetch: refetchProducts } = useQuery({
    ...queryKeys.products.withDetails(),
    queryFn: () => getProductsWithDetails(),
  });
  const products = useMemo(
    () => (rawProducts ? rawProducts.map(transformProduct) : []),
    [rawProducts],
  );
  const selectedProduct = useMemo(
    () =>
      selectedDetail
        ? (products.find((p) => p.id === selectedDetail.productId) ?? null)
        : null,
    [products, selectedDetail],
  );

  const { handleAddProduct, isSaving } = useAddProduct({
    refetch: () => {
      void refetchProducts();
      void refetchStock();
    },
    setShowAddDialog: (open) => {
      setShowEditDialog(open);
      if (!open) {
        setEditingProduct(null);
        setEditingFocusField(undefined);
      }
    },
  });

  const handleSelectProduct = (
    productId: string,
    options?: { tab?: string; batchId?: string },
  ) => {
    setSelectedDetail({
      productId,
      tab: options?.tab ?? "details",
      highlightBatchId: options?.batchId ?? null,
    });
  };

  const stockData = stockDataRaw || [];

  const getStatus = (
    quantity: number,
    reorderLevel: number,
  ): StockItem["status"] => {
    if (quantity === 0) return "critical";
    if (quantity <= reorderLevel * 0.5) return "critical";
    if (quantity <= reorderLevel) return "low";
    if (quantity > reorderLevel * 3) return "overstock";
    return "healthy";
  };

  const stockItems: StockItem[] = stockData.map((item) => ({
    ...item,
    product_id: item.id,
    unit_price: item.selling_price || 0,
    unit_cost: item.cost_price || 0,
    status: getStatus(item.quantity, item.reorder_level || 10),
  }));

  const loading = stockLoading || stats.loading;

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          {[...Array(4)].map((_, i) => (
            <Card key={i}>
              <CardContent className="p-4">
                <div className="flex items-center justify-between">
                  <div className="space-y-2">
                    <Skeleton className="h-4 w-24" />
                    <Skeleton className="h-8 w-20" />
                  </div>
                  <Skeleton className="h-8 w-8 rounded-full" />
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card>
            <CardHeader>
              <Skeleton className="h-6 w-48" />
              <Skeleton className="h-4 w-64" />
            </CardHeader>
            <CardContent className="space-y-4">
              {[...Array(4)].map((_, i) => (
                <div key={i} className="space-y-2">
                  <Skeleton className="h-4 w-full" />
                  <Skeleton className="h-2 w-full" />
                </div>
              ))}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <Skeleton className="h-6 w-32" />
              <Skeleton className="h-4 w-48" />
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-2 gap-3">
                {[...Array(4)].map((_, i) => (
                  <Skeleton key={i} className="h-20 w-full" />
                ))}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col lg:flex-1 lg:min-h-0 gap-6">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 lg:flex-1 lg:min-h-0">
        <NeedsAttention
          stockData={stockItems}
          onSelectProduct={handleSelectProduct}
        />
        <FastMovers
          onSelectProduct={(productId) => handleSelectProduct(productId)}
        />
      </div>

      <StockCapitalInsights onSelectProduct={handleSelectProduct} />

      <ResponsiveDetailPanel
        open={!!selectedProduct}
        onOpenChange={(open) => {
          if (!open) setSelectedDetail(null);
        }}
      >
        <CatalogDetailPanel
          product={selectedProduct}
          className="border-none rounded-none"
          onEditProduct={(product, focusField) => {
            setEditingProduct(product);
            setEditingFocusField(focusField);
            setShowEditDialog(true);
          }}
          onClose={() => setSelectedDetail(null)}
          activeTab={selectedDetail?.tab}
          onTabChange={(tab) =>
            setSelectedDetail((prev) => (prev ? { ...prev, tab } : null))
          }
          highlightBatchId={selectedDetail?.highlightBatchId}
        />
      </ResponsiveDetailPanel>

      <AddProductDialog
        open={showEditDialog}
        onOpenChange={(open) => {
          setShowEditDialog(open);
          if (!open) {
            setEditingProduct(null);
            setEditingFocusField(undefined);
          }
        }}
        onAddProduct={handleAddProduct}
        editingProduct={editingProduct}
        initialFocusField={editingFocusField}
        isSubmitting={isSaving}
      />
    </div>
  );
}
