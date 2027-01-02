import React, { useCallback, useMemo, useRef, useState } from "react";
import { AlertCircle } from "lucide-react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { maxStockLevelError } from "./add-product-form-state";
import { Product } from "./types";
import { useAuth } from "@/lib/context/auth-context";
import { useHasPermission } from "@/lib/hooks/use-permissions";
import { useStockVisibility } from "@/lib/hooks/use-stock-visibility";
import { AVG_COST_HINT } from "@/lib/constants/cost-hints";
import { SortableHeaderCell } from "@/components/ui/sortable-header-cell";
import { RequestItemDialog } from "@/components/pos/request-item-dialog";
import { BarcodePrintDialog } from "@/components/stock-batch/barcode-print-dialog";
import { ProductDeleteDialog } from "./product-delete-dialog";
import { CATALOG_GRID_COLS, CatalogRow } from "./catalog-row";
import { CatalogListSkeleton, EmptyCatalogList } from "./catalog-list-states";
import { EmptyState } from "@/components/ui/empty-state";
import { useQuickEditProductMutation } from "@/lib/hooks/use-product-quick-edit-mutation";
import { useSubmitStockAuditMutation } from "@/lib/hooks/use-stock-audit-mutation";
import { useHasTouchCapability } from "@/lib/hooks/use-has-touch-capability";
import { useMediaQuery } from "@/hooks/use-media-query";
import { useUppercaseDisplayClass } from "@/lib/hooks/use-uppercase-display";
import { getCategoryList } from "@/lib/db/queries/categories";
import { queryKeys } from "@/lib/query-keys";
import type { SortDirection } from "@/lib/hooks/use-sortable-data";
import { ScrollToTopButton } from "@/components/ui/scroll-to-top-button";
import { useArrowKeyScroll } from "@/lib/hooks/use-arrow-key-scroll";

type ProductSortKey =
  | "name"
  | "category"
  | "costPrice"
  | "sellingPrice"
  | "stockQuantity"
  | "reorderLevel";

function runWithErrorToast(task: () => Promise<void>, failureMessage: string) {
  task().catch(() => toast.error(failureMessage));
}

interface CatalogListProps {
  notCountedLabel?: string;
  isLoading?: boolean;
  /** The catalog read itself failed, as opposed to returning zero rows. */
  loadFailed?: boolean;
  onRetryLoad?: () => void;
  filteredProducts: Product[];
  totalCount: number;
  isFuzzyFallback: boolean;
  formatCurrency: (amount: number) => string;
  onSelectProduct: (product: Product) => void;
  onEditProduct: (product: Product, focusField?: "name" | "sellingPrice") => void;
  selectedProductId?: string;
  sortKey: ProductSortKey | null;
  sortDirection: SortDirection;
  onToggleSort: (key: ProductSortKey) => void;
  onProductUpdated: () => void;
  owedByProduct?: Map<string, number>;
  // Lets the catalog close a detail panel that is still showing the product the row context menu just deleted - the panel's…
  // Rationale: docs/CLIENT_COMMENTS.md#block-components-products-catalog-list-tsx-L51
  onProductDeleted?: (productId: string) => void;
}

export function CatalogList({
  isLoading = false,
  loadFailed = false,
  onRetryLoad,
  filteredProducts,
  totalCount,
  isFuzzyFallback,
  formatCurrency,
  notCountedLabel,
  onSelectProduct,
  onEditProduct,
  selectedProductId,
  sortKey,
  sortDirection,
  onToggleSort,
  onProductUpdated,
  owedByProduct,
  onProductDeleted,
}: CatalogListProps) {
  const { canManageStockBatch, isAdmin, user } = useAuth();
  const showCostColumn = useHasPermission("view_cost_fields");
  const canEditBatch = useHasPermission("edit_batch_details");
  const canEditSellingPrice = useHasPermission("edit_product_price");
  const canAdjustStockQuantity = useHasPermission("adjust_stock_counts");
  const showStockQuantity =
    useStockVisibility().canSeeQuantities || canAdjustStockQuantity;
  const canPrintLabels = useHasPermission("print_product_labels");
  const canDeleteProducts = useHasPermission("delete_products");
  const [showRequestDialog, setShowRequestDialog] = useState(false);
  // The row context menu reuses the detail panel's two dialogs, so the catalog
  // hosts one instance of each and the rows only name a target.
  const [labelTarget, setLabelTarget] = useState<Product | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{
    id: string;
    name: string;
  } | null>(null);
  // A 2-in-1 laptop's trackpad still lets it hover, but a user tapping its touchscreen directly never fires :hover — so the…
  // Rationale: docs/CLIENT_COMMENTS.md#line-components-products-catalog-list-tsx-L89
  const hasTouchCapability = useHasTouchCapability();
  const capsClass = useUppercaseDisplayClass();
  // Matches the sm: breakpoint the two row layouts used to be gated on in CSS.
  // Rationale: docs/CLIENT_COMMENTS.md#line-components-products-catalog-list-tsx-L95
  const isDesktop = useMediaQuery("(min-width: 640px)");

  const { data: categoryRows } = useQuery({
    ...queryKeys.categories.list(),
    queryFn: () => getCategoryList(),
  });
  // Memoized: this array is a prop of every visible row's category cell, so a
  // fresh one per render defeated the row memoization below.
  const categoryOptions = useMemo(
    () => categoryRows?.map((c) => c.name) ?? [],
    [categoryRows],
  );

  // Destructured to the stable member on purpose:
  // Rationale: docs/CLIENT_COMMENTS.md#line-components-products-catalog-list-tsx-L112
  const { mutateAsync: quickEditProduct } = useQuickEditProductMutation();
  const { mutateAsync: submitStockAudit } = useSubmitStockAuditMutation();

  const saveCategory = useCallback(
    (product: Product, category: string) =>
      runWithErrorToast(async () => {
        await quickEditProduct({ id: product.id, category });
        onProductUpdated();
      }, "Failed to update category. Please try again."),
    [quickEditProduct, onProductUpdated],
  );

  const saveSellingPrice = useCallback(
    (product: Product, sellingPrice: number) =>
      runWithErrorToast(async () => {
        await quickEditProduct({ id: product.id, sellingPrice });
        onProductUpdated();
      }, "Failed to update selling price. Please try again."),
    [quickEditProduct, onProductUpdated],
  );

  const saveReorderLevel = useCallback(
    (product: Product, reorderLevel: number) => {
      const limitError = maxStockLevelError({ ...product, reorderLevel });
      if (limitError) {
        toast.error(limitError);
        return;
      }
      runWithErrorToast(async () => {
        await quickEditProduct({ id: product.id, reorderLevel });
        onProductUpdated();
      }, "Failed to update reorder level. Please try again.");
    },
    [quickEditProduct, onProductUpdated],
  );

  const saveStockQuantity = useCallback(
    (product: Product, stockQuantity: number) =>
      runWithErrorToast(async () => {
        await submitStockAudit({
          items: [
            {
              productId: product.id,
              systemQty: product.stockQuantity,
              countedQty: stockQuantity,
              reason: "Quick edit from catalog",
            },
          ],
          performedBy: user?.id || null,
        });
        onProductUpdated();
      }, "Failed to update stock. Please try again."),
    [submitStockAudit, user?.id, onProductUpdated],
  );

  const openLabelDialog = useCallback((product: Product) => {
    setLabelTarget(product);
  }, []);

  const openDeleteDialog = useCallback((product: Product) => {
    setDeleteTarget({ id: product.id, name: product.name });
  }, []);

  const scrollRef = useRef<HTMLDivElement>(null);
  // Row height differs between the stacked mobile layout and the desktop grid row, so this measures actual rendered height p…
  // Rationale: docs/CLIENT_COMMENTS.md#line-components-products-catalog-list-tsx-L186
  const rowVirtualizer = useVirtualizer({
    count: filteredProducts.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => (isDesktop ? 72 : 116),
    overscan: 8,
    paddingEnd: 32,
  });
  useArrowKeyScroll(scrollRef);

  return (
    <div className="flex flex-col h-full min-h-0">
      {isFuzzyFallback && filteredProducts.length > 0 && (
        <div className="bg-amber-500/10 text-amber-600 px-4 py-2 text-sm border-b border-amber-500/20 text-center font-medium">
          Did you mean? (No exact matches found. Showing closest names.)
        </div>
      )}

      {/* Header */}
      <div
        className={`hidden sm:grid gap-2 ${showCostColumn ? CATALOG_GRID_COLS.withCost : CATALOG_GRID_COLS.withoutCost} px-4 py-2.5 text-[11px] font-bold text-muted-foreground uppercase tracking-wide border-b border-border shrink-0`}
      >
        <SortableHeaderCell
          label="Product"
          active={sortKey === "name"}
          direction={sortDirection}
          onClick={() => onToggleSort("name")}
        />
        <SortableHeaderCell
          label="Category"
          active={sortKey === "category"}
          direction={sortDirection}
          onClick={() => onToggleSort("category")}
        />
        {showCostColumn && (
          <SortableHeaderCell
            label="Avg Cost"
            tooltip={AVG_COST_HINT}
            active={sortKey === "costPrice"}
            direction={sortDirection}
            onClick={() => onToggleSort("costPrice")}
          />
        )}
        <SortableHeaderCell
          label="S. Price"
          active={sortKey === "sellingPrice"}
          direction={sortDirection}
          onClick={() => onToggleSort("sellingPrice")}
        />
        {showStockQuantity ? (
          <SortableHeaderCell
            label="Stock"
            active={sortKey === "stockQuantity"}
            direction={sortDirection}
            onClick={() => onToggleSort("stockQuantity")}
          />
        ) : (
          <div>Stock</div>
        )}
        <SortableHeaderCell
          label="Reorder"
          active={sortKey === "reorderLevel"}
          direction={sortDirection}
          onClick={() => onToggleSort("reorderLevel")}
        />
      </div>

      {/* Rows */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto stable-scrollbar pb-8 sm:pb-0 mb-2 sm:mb-4"
      >
        {isLoading && filteredProducts.length === 0 && <CatalogListSkeleton />}
        {!isLoading && loadFailed && (
          <EmptyState
            icon={AlertCircle}
            title="Couldn't load the catalog on this device"
            description="The product list couldn't be read from this device's local database. Nothing is lost — try again."
            action={
              onRetryLoad ? { label: "Retry", onClick: onRetryLoad } : undefined
            }
          />
        )}
        {!isLoading && !loadFailed && filteredProducts.length === 0 && (
          <EmptyCatalogList
            totalCount={totalCount}
            isAdmin={isAdmin}
            isAuditor={user?.role === "auditor"}
            onRequestProduct={() => setShowRequestDialog(true)}
          />
        )}
        {filteredProducts.length > 0 && (
          <div
            className="relative w-full"
            style={{ height: rowVirtualizer.getTotalSize() }}
          >
            {rowVirtualizer.getVirtualItems().map((virtualRow) => {
              const product = filteredProducts[virtualRow.index];
              return (
                <div
                  key={product.id}
                  data-index={virtualRow.index}
                  ref={rowVirtualizer.measureElement}
                  className="absolute top-0 left-0 w-full pb-2 sm:pb-0"
                  style={{ transform: `translateY(${virtualRow.start}px)` }}
                >
                  <CatalogRow
                    product={product}
                    notCountedLabel={notCountedLabel}
                    isSelected={selectedProductId === product.id}
                    isDesktop={isDesktop}
                    capsClass={capsClass}
                    categoryOptions={categoryOptions}
                    canEdit={canManageStockBatch}
                    showCostColumn={showCostColumn}
                    canEditBatch={canEditBatch}
                    canEditSellingPrice={canEditSellingPrice}
                    canAdjustStockQuantity={canAdjustStockQuantity}
                    showStockQuantity={showStockQuantity}
                    hasTouchCapability={hasTouchCapability}
                    owedQuantity={owedByProduct?.get(product.id) ?? 0}
                    canPrintLabels={canPrintLabels}
                    canDeleteProducts={canDeleteProducts}
                    formatCurrency={formatCurrency}
                    onSelect={onSelectProduct}
                    onSaveCategory={saveCategory}
                    onSaveSellingPrice={saveSellingPrice}
                    onSaveStockQuantity={saveStockQuantity}
                    onSaveReorderLevel={saveReorderLevel}
                    onPrintLabel={openLabelDialog}
                    onDeleteProduct={openDeleteDialog}
                    onEditProduct={onEditProduct}
                  />
                </div>
              );
            })}
          </div>
        )}
      </div>
      <ScrollToTopButton scrollRef={scrollRef} />
      <RequestItemDialog
        open={showRequestDialog}
        onOpenChange={setShowRequestDialog}
      />
      {labelTarget && (
        <BarcodePrintDialog
          isOpen
          onClose={() => setLabelTarget(null)}
          product={{
            id: labelTarget.id,
            name: labelTarget.name,
            barcode: labelTarget.barcode,
            unit_price: labelTarget.sellingPrice,
          }}
        />
      )}
      <ProductDeleteDialog
        target={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onSuccess={() => {
          const deletedId = deleteTarget?.id;
          setDeleteTarget(null);
          if (deletedId) onProductDeleted?.(deletedId);
          onProductUpdated();
        }}
      />
    </div>
  );
}
