import React from "react";
import { terminology } from "@/lib/context/store-terminology";
import { Barcode, ChevronRight, Eye, Trash2 } from "lucide-react";
import { Product } from "./types";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  EditableCategoryCell,
  EditableQuickNumberCell,
} from "./catalog-editable-cells";
import { describeStock } from "@/lib/utils/stock-status";
import { ProductImage } from "./product-image";
import { EditProductPencil } from "./edit-product-pencil";
import { useProductImageConfig } from "@/lib/product-images/config-store";
import { CatalogCostCell } from "./batch-cost/catalog-cost-cell";

const NO_LABEL_PERMISSION =
  "You don't have permission to print product labels. Ask an admin for the “Print Product Labels” permission.";
const NO_DELETE_PERMISSION =
  "You don't have permission to delete products. Ask an admin for the “Delete Products” permission.";
// The `title` above can never surface on a disabled item - the menu applies data-[disabled]:pointer-events-none, so it nev…
// Rationale: docs/CLIENT_COMMENTS.md#line-components-products-catalog-row-tsx-L19
const NO_LABEL_PERMISSION_HINT = "Needs the “Print Product Labels” permission";
const NO_DELETE_PERMISSION_HINT = "Needs the “Delete Products” permission";

// Literal class strings, not a template:
// Rationale: docs/CLIENT_COMMENTS.md#block-components-products-catalog-row-tsx-L26
export const CATALOG_GRID_COLS = {
  withCost: "grid-cols-[minmax(0,1fr)_150px_90px_90px_100px_90px]",
  withoutCost: "grid-cols-[minmax(0,1fr)_150px_90px_100px_90px]",
} as const;

export interface CatalogRowProps {
  notCountedLabel?: string;
  product: Product;
  isSelected: boolean;
  // Which of the two layouts to mount.
  // Rationale: docs/CLIENT_COMMENTS.md#block-components-products-catalog-row-tsx-L37
  isDesktop: boolean;
  capsClass: string;
  categoryOptions: string[];
  canEdit: boolean;
  showCostColumn: boolean;
  canEditBatch?: boolean;
  canEditSellingPrice: boolean;
  canAdjustStockQuantity: boolean;
  showStockQuantity: boolean;
  hasTouchCapability: boolean;
  canPrintLabels: boolean;
  canDeleteProducts: boolean;
  owedQuantity?: number;
  formatCurrency: (amount: number) => string;
  onSelect: (product: Product) => void;
  onSaveCategory: (product: Product, category: string) => void;
  onSaveSellingPrice: (product: Product, sellingPrice: number) => void;
  onSaveStockQuantity: (product: Product, stockQuantity: number) => void;
  onSaveReorderLevel: (product: Product, reorderLevel: number) => void;
  onPrintLabel: (product: Product) => void;
  onDeleteProduct: (product: Product) => void;
  onEditProduct: (product: Product, focusField?: "name" | "sellingPrice") => void;
}

function CatalogRowInner({
  product,
  notCountedLabel = "Not counted",
  isSelected,
  isDesktop,
  capsClass,
  categoryOptions,
  canEdit,
  showCostColumn,
  canEditBatch = false,
  canEditSellingPrice,
  canAdjustStockQuantity,
  showStockQuantity,
  hasTouchCapability,
  canPrintLabels,
  canDeleteProducts,
  owedQuantity = 0,
  formatCurrency,
  onSelect,
  onSaveCategory,
  onSaveSellingPrice,
  onSaveStockQuantity,
  onSaveReorderLevel,
  onPrintLabel,
  onDeleteProduct,
  onEditProduct,
}: CatalogRowProps) {
  const showThumbnail = useProductImageConfig().enabled;
  const thumbnail = (sizeClass: string, sizePx: number) =>
    showThumbnail && (
      <ProductImage
        imageKey={product.imageKey}
        categoryName={product.category}
        productName={product.name}
        alt=""
        sizePx={sizePx}
        className={`${sizeClass} shrink-0 rounded-lg bg-primary/5 text-primary/60`}
        iconClassName="h-4 w-4"
      />
    );
  const isUntracked = product.trackStock === false;
  const notCounted = product.isAddon ? terminology("general").stock_not_counted : notCountedLabel;
  const stockColour = isUntracked
    ? "text-muted-foreground"
    : product.stockQuantity <= product.reorderLevel
      ? "text-destructive"
      : "text-primary";
  const row = (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onSelect(product)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect(product);
        }
      }}
      className={`group px-4 py-3 sm:py-2 rounded-xl sm:rounded-none border sm:border-t-0 sm:border-r-0 sm:border-b border-border cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset transition-colors ${
        isSelected
          ? "bg-primary/5 border-l-2 border-l-primary"
          : "bg-card sm:bg-transparent hover:bg-muted/50 border-l-2 border-l-transparent"
      }`}
    >
      {!isDesktop && (
        <div
          data-catalog-row-mobile
          className="space-y-2.5"
        >
          <div className="flex items-start gap-3">
            {thumbnail("h-10 w-10 mt-0.5", 40)}
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-start justify-between gap-2">
                <div className={`min-w-0 flex-1 text-[15px] font-bold leading-snug text-foreground line-clamp-2 ${capsClass}`}>
                  {product.name}
                </div>
                <ChevronRight className="w-4 h-4 mt-1 shrink-0 text-muted-foreground/40" />
              </div>
              <div className="text-[12.5px] text-muted-foreground truncate">
                {product.barcode || product.id.slice(0, 8)} ·{" "}
                <span className={capsClass}>
                  {product.category || "Uncategorized"}
                </span>
              </div>
            </div>
          </div>
          <div className="pt-2.5 border-t border-border/50 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap min-w-0">
              <span
                className={`text-[13px] font-semibold ${
                  isUntracked
                    ? "text-muted-foreground"
                    : product.stockQuantity <= product.reorderLevel
                      ? "text-orange-600 dark:text-orange-400"
                      : "text-emerald-600 dark:text-emerald-400"
                }`}
              >
                {isUntracked
                  ? notCounted
                  : showStockQuantity
                    ? `${product.stockQuantity} ${product.baseUnit || "unit"}${product.stockQuantity === 1 ? "" : "s"}`
                    : describeStock(product.stockQuantity, product.reorderLevel, false)}
              </span>
              {owedQuantity > 0 && (
                <span className="text-[10.5px] font-semibold text-amber-700 bg-amber-100 dark:bg-amber-500/20 dark:text-amber-400 px-1.5 py-0.5 rounded-full border border-amber-200 dark:border-amber-500/30 whitespace-nowrap">
                  {showStockQuantity ? `${owedQuantity} owed` : "Stock owed"}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <span className="text-[15px] font-bold text-foreground tabular-nums">
                {formatCurrency(product.sellingPrice)}
              </span>
              {canEdit && (
                <EditProductPencil
                  productName={product.name}
                  hasTouchCapability={hasTouchCapability}
                  onClick={() => onEditProduct(product, "sellingPrice")}
                />
              )}
            </div>
          </div>
        </div>
      )}

      {isDesktop && (
        <div
          data-catalog-row-desktop
          className={`grid gap-2 items-center ${showCostColumn ? CATALOG_GRID_COLS.withCost : CATALOG_GRID_COLS.withoutCost}`}
        >
          <div className="min-w-0 pr-2 flex items-center gap-2">
            {thumbnail("h-8 w-8", 32)}
            <div className="min-w-0">
              <div className="text-[13px] font-semibold flex items-center gap-2">
                <span className={`min-w-0 truncate ${capsClass}`}>{product.name}</span>
                {canEdit && (
                  <EditProductPencil
                    productName={product.name}
                    hasTouchCapability={hasTouchCapability}
                    onClick={() => onEditProduct(product, "name")}
                  />
                )}
              </div>
              <div className="text-[11px] text-muted-foreground truncate">
                {product.barcode || product.id.slice(0, 8)}
              </div>
            </div>
          </div>
          <EditableCategoryCell
            product={product}
            categoryOptions={categoryOptions}
            canEdit={canEdit}
            hasTouchCapability={hasTouchCapability}
            onSave={onSaveCategory}
          />
          {showCostColumn && (
            <CatalogCostCell
              product={product}
              canEditBatch={canEditBatch}
              canSeeQuantities={showStockQuantity}
              formatCurrency={formatCurrency}
              onChangeSellingPrice={onEditProduct}
            />
          )}
          <EditableQuickNumberCell
            displayValue={formatCurrency(product.sellingPrice)}
            value={product.sellingPrice}
            parse={parseFloat}
            step="any"
            widthClassName="w-20"
            canEdit={canEdit && canEditSellingPrice}
            hasTouchCapability={hasTouchCapability}
            ariaLabel={`Edit selling price for ${product.name} (${formatCurrency(product.sellingPrice)})`}
            onSave={(val) => onSaveSellingPrice(product, val)}
          />
          <div className="flex flex-col items-start gap-0.5 min-w-0">
            {isUntracked ? (
              <div className="text-[13px] font-medium text-muted-foreground">{notCounted}</div>
            ) : showStockQuantity ? (
              <EditableQuickNumberCell
                displayValue={`${product.stockQuantity} ${product.baseUnit || "unit"}${product.stockQuantity === 1 ? "" : "s"}`}
                displayClassName={`text-[13px] font-semibold ${stockColour}`}
                value={product.stockQuantity}
                parse={(raw) => parseInt(raw, 10)}
                canEdit={canEdit && canAdjustStockQuantity}
                hasTouchCapability={hasTouchCapability}
                ariaLabel={`Edit stock quantity for ${product.name} (${product.stockQuantity})`}
                onSave={(val) => onSaveStockQuantity(product, val)}
              />
            ) : (
              <div className={`text-[13px] font-semibold ${stockColour}`}>
                {describeStock(product.stockQuantity, product.reorderLevel, false)}
              </div>
            )}
            {owedQuantity > 0 && (
              <span className="text-[10px] font-semibold text-amber-700 bg-amber-100 dark:bg-amber-500/20 dark:text-amber-400 px-1.5 py-0.5 rounded-full border border-amber-200 dark:border-amber-500/30 whitespace-nowrap">
                {showStockQuantity ? `${owedQuantity} owed` : "Stock owed"}
              </span>
            )}
          </div>
          {isUntracked ? (
            <div className="text-[13px] text-muted-foreground">-</div>
          ) : (
            <EditableQuickNumberCell
              displayValue={String(product.reorderLevel)}
              displayClassName="text-[13px] text-muted-foreground"
              value={product.reorderLevel}
              parse={(raw) => parseInt(raw, 10)}
              canEdit={canEdit}
              hasTouchCapability={hasTouchCapability}
              ariaLabel={`Edit reorder level for ${product.name} (${product.reorderLevel})`}
              onSave={(val) => onSaveReorderLevel(product, val)}
            />
          )}
        </div>
      )}
    </div>
  );

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{row}</ContextMenuTrigger>
      <ContextMenuContent className="w-56">
        <ContextMenuItem onSelect={() => onSelect(product)}>
          <Eye className="w-4 h-4 mr-2" />
          View details
        </ContextMenuItem>
        <ContextMenuItem
          disabled={!canPrintLabels}
          title={canPrintLabels ? undefined : NO_LABEL_PERMISSION}
          onSelect={() => onPrintLabel(product)}
          className="items-start"
        >
          <Barcode className="w-4 h-4 mr-2 mt-0.5" />
          <span className="flex flex-col gap-0.5">
            Print barcode label
            {!canPrintLabels && (
              <span className="text-[11px] leading-tight text-muted-foreground">
                {NO_LABEL_PERMISSION_HINT}
              </span>
            )}
          </span>
        </ContextMenuItem>
        <ContextMenuItem
          variant="destructive"
          disabled={!canDeleteProducts}
          title={canDeleteProducts ? undefined : NO_DELETE_PERMISSION}
          onSelect={() => onDeleteProduct(product)}
          className="items-start"
        >
          <Trash2 className="w-4 h-4 mr-2 mt-0.5" />
          <span className="flex flex-col gap-0.5">
            Delete product
            {!canDeleteProducts && (
              <span className="text-[11px] leading-tight text-muted-foreground">
                {NO_DELETE_PERMISSION_HINT}
              </span>
            )}
          </span>
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}

/** Memoized: without this every visible row re-rendered on any parent render
 * (a keystroke in the filter bar, a sort toggle, a mutation settling), which
 * with the editable cells inside it is the expensive part of this screen. */
export const CatalogRow = React.memo(CatalogRowInner);
