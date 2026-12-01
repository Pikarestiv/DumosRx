"use client";

import { HintTooltip } from "@/components/ui/hint-tooltip";
import { CURRENT_COST_HINT } from "@/lib/constants/cost-hints";
import React, { useMemo } from "react";
import { Trash2, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { DatePickerInput } from "@/components/ui/date-picker-input";
import { EditableNumberCell } from "@/components/ui/editable-number-cell";
import { POSellPriceCell } from "./po-sell-price-cell";
import { POWasMarker } from "./po-was-marker";
import type { RevertableField } from "./order-screen/po-draft-state";
import { clampMoneyInput, getImmediateUnitCost, getLineTotal } from "./po-line-item-math";
import { useFormatCurrency } from "@/lib/hooks/use-format-currency";
import type { POProduct } from "@/lib/db/queries/procurement";
import { ProductName } from "@/components/ui/product-name";
import { EditProductPencil } from "@/components/products/edit-product-pencil";
import { useHasTouchCapability } from "@/lib/hooks/use-has-touch-capability";
import { POLineIntelligenceCues } from "./po-line-intelligence-cues";
import type {
  BranchRebalanceSuggestion,
  ProductSupplierPriceInsight,
} from "@/lib/db/queries/po-line-intelligence";

export interface POLineItemDraft {
  id?: string;
  product_id: string;
  product_name: string;
  bulk_unit: string;
  bulk_quantity: number;
  units_per_bulk: number;
  product_units_per_bulk?: number;
  unit_cost: number;
  subtotal: number;
  cost_price_override?: number | string;
  lot_number?: string;
  expiry_date?: string;
  selling_price?: number | string;
}

// A line paired with its index in the order's real item array.
// Rationale: docs/CLIENT_COMMENTS.md#block-components-procurement-po-item-ledger-table-tsx-L30
export interface POItemRow {
  item: POLineItemDraft;
  index: number;
}

interface POItemLedgerTableProps {
  rows: POItemRow[];
  products: POProduct[];
  onUpdateItem: (index: number, patch: Partial<POLineItemDraft>) => void;
  onRemoveItem: (index: number) => void;
  onEditProduct?: (productId: string, focusField?: "name" | "sellingPrice") => void;
  onFocusSearch?: () => void;
  isFiltered?: boolean;
  baseline?: Map<string, POLineItemDraft>;
  onRevertField?: (lineId: string, field: RevertableField) => void;
  priceInsights?: Map<string, ProductSupplierPriceInsight>;
  branchRebalances?: Map<string, BranchRebalanceSuggestion>;
  canViewCost?: boolean;
  canTransfer?: boolean;
  onRequestTransfer?: (rebalance: BranchRebalanceSuggestion, item: POLineItemDraft) => void;
}

const GRID_COLS = "grid-cols-[minmax(220px,1fr)_90px_100px_110px_120px_130px_130px_120px_130px_36px]";

/** Keyed by product id once per render instead of a products.find() per row:
 * that scan was O(rows x catalog) on every keystroke in any row's input. */
export function useProductMap(products: POProduct[]) {
  return useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
}

// Memoised so editing one line's quantity re-renders that line only, not every other line's inputs, date picker and price…
// Rationale: docs/CLIENT_COMMENTS.md#block-components-procurement-po-item-ledger-table-tsx-L57
const POItemLedgerRow = React.memo(function POItemLedgerRow({
  item,
  index,
  product,
  gridCols,
  onUpdateItem,
  onRemoveItem,
  onEditProduct,
  baseline,
  onRevertField,
  priceInsight,
  rebalance,
  canViewCost = true,
  canTransfer = false,
  onRequestTransfer,
}: {
  item: POLineItemDraft;
  index: number;
  product: POProduct | undefined;
  gridCols: string;
  onUpdateItem: (index: number, patch: Partial<POLineItemDraft>) => void;
  onRemoveItem: (index: number) => void;
  onEditProduct?: (productId: string, focusField?: "name" | "sellingPrice") => void;
  baseline?: Map<string, POLineItemDraft>;
  onRevertField?: (lineId: string, field: RevertableField) => void;
  priceInsight?: ProductSupplierPriceInsight;
  rebalance?: BranchRebalanceSuggestion;
  canViewCost?: boolean;
  canTransfer?: boolean;
  onRequestTransfer?: (rebalance: BranchRebalanceSuggestion, item: POLineItemDraft) => void;
}) {
  const formatCurrency = useFormatCurrency();
  const was = (field: RevertableField) => <POWasMarker item={item} field={field} baseline={baseline} onRevert={onRevertField} />;
  const hasTouchCapability = useHasTouchCapability();
  const currentCost = product?.cost_price ?? 0;
  const stock = product?.stock_quantity ?? 0;
  const effectiveUnitCost = getImmediateUnitCost(item, product?.units_per_bulk);
  const total = getLineTotal(item);

  return (
    <div role="row" className={`group grid ${gridCols} items-center`}>
      <div role="cell" className="px-3 py-2 sticky left-0 bg-card">
        <div className="flex items-center gap-1">
          <ProductName
            name={item.product_name}
            tooltipSuffix={`${item.bulk_unit}(s)`}
            className="font-semibold text-foreground"
          />
          {onEditProduct && (
            <EditProductPencil
              productName={item.product_name}
              hasTouchCapability={hasTouchCapability}
              onClick={() => onEditProduct(item.product_id, "name")}
            />
          )}
        </div>
        <div className="text-[11px] text-muted-foreground/70">{item.bulk_unit}(s)</div>
        <POLineIntelligenceCues
          priceInsight={priceInsight}
          rebalance={rebalance}
          canViewCost={canViewCost}
          canTransfer={canTransfer}
          onRequestTransfer={
            onRequestTransfer ? (r) => onRequestTransfer(r, item) : undefined
          }
        />
      </div>

      <div role="cell" className="px-3 py-2 text-right text-muted-foreground">
        {stock}
      </div>

      <div role="cell" className="px-3 py-2 flex flex-col items-end">
        <EditableNumberCell
          value={item.bulk_quantity}
          onCommit={(val) => onUpdateItem(index, { bulk_quantity: val })}
          parse={(raw) => parseInt(raw, 10)}
          min={0}
          widthClassName="w-16"
          ariaLabel={`Received for ${item.product_name}`}
        />
        {was("bulk_quantity")}
      </div>

      <div role="cell" className="px-3 py-2 text-right text-muted-foreground">
        {formatCurrency(currentCost)}
      </div>

      <div role="cell" className="px-3 py-2 flex flex-col items-end">
        <Input
          type="number"
          min={0}
          step="any"
          className="w-24 text-right"
          aria-label={`New Cost for ${item.product_name}`}
          placeholder={formatCurrency(currentCost)}
          value={item.cost_price_override ?? ""}
          onChange={(e) =>
            onUpdateItem(index, {
              cost_price_override: clampMoneyInput(e.target.value),
            })
          }
        />
        {was("cost_price_override")}
      </div>

      <div role="cell" className="px-3 py-2">
        <DatePickerInput
          value={item.expiry_date}
          onChange={(val) => onUpdateItem(index, { expiry_date: val })}
          ariaLabel={`Expiry date for ${item.product_name}`}
          placeholder="Select"
          disablePast
          fromYear={new Date().getFullYear()}
          toYear={new Date().getFullYear() + 15}
        />
        {was("expiry_date")}
      </div>
      <div role="cell" className="px-3 py-2">
        <Input
          className="min-w-24"
          aria-label={`Lot or batch number for ${item.product_name}`}
          placeholder="e.g. BATCH-123"
          value={item.lot_number || ""}
          onChange={(e) => onUpdateItem(index, { lot_number: e.target.value })}
        />
        {was("lot_number")}
      </div>

      <div role="cell" className="px-3 py-2 text-right font-semibold text-foreground">
        {formatCurrency(total)}
      </div>

      <div role="cell" className="px-3 py-2 flex justify-end">
        <POSellPriceCell
          productName={item.product_name}
          sellingPrice={product?.selling_price}
          unitCost={effectiveUnitCost}
          previousCost={product?.cost_price}
          onEditProduct={onEditProduct ? () => onEditProduct(item.product_id, "sellingPrice") : undefined}
        />
      </div>

      <div role="cell" className="px-3 py-2 flex justify-end">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={`Remove ${item.product_name}`}
          className="h-7 w-7 text-muted-foreground hover:text-destructive"
          onClick={() => onRemoveItem(index)}
        >
          <Trash2 className="w-3.5 h-3.5" />
        </Button>
      </div>
    </div>
  );
});

/** Bulk item-entry table for every purchase order: quantity, cost, lot,
 * expiry and the read-only selling price, so an order can be built and
 * received in one pass. Built on the same div/ARIA-table conventions as
 * receive-ledger-table.tsx. */
export function POItemLedgerTable({
  rows,
  products,
  onUpdateItem,
  onRemoveItem,
  onEditProduct,
  onFocusSearch,
  isFiltered,
  baseline,
  onRevertField,
  priceInsights,
  branchRebalances,
  canViewCost = true,
  canTransfer = false,
  onRequestTransfer,
}: POItemLedgerTableProps) {
  const gridCols = GRID_COLS;
  const productMap = useProductMap(products);

  return (
    <div className="border border-border rounded-xl overflow-x-auto">
      <div role="table" aria-label="Order items" className="w-full text-[12.5px]">
        <div role="rowgroup">
          <div role="row" className={`grid ${gridCols} bg-muted/40 text-muted-foreground text-[11px] uppercase font-semibold`}>
            <div role="columnheader" className="text-left px-3 py-2 sticky left-0 bg-muted/40">Item</div>
            <div
              role="columnheader"
              className="text-right px-3 py-2"
              title="Quantity currently on hand, before this order is received"
            >
              Stock
            </div>
            <div role="columnheader" className="text-right px-3 py-2">Received</div>
            <HintTooltip text={CURRENT_COST_HINT}>
              <div role="columnheader" tabIndex={0} className="text-right px-3 py-2">
                Current Cost
              </div>
            </HintTooltip>
            <div
              role="columnheader"
              className="text-right px-3 py-2"
              title="The cost you're actually paying this time - leave blank to keep using the product's current cost"
            >
              New Cost
            </div>
            <div role="columnheader" className="text-left px-3 py-2">Expiry</div>
            <div role="columnheader" className="text-left px-3 py-2">Lot/Batch</div>
            <div role="columnheader" className="text-right px-3 py-2">Total</div>
            <div
              role="columnheader"
              className="text-right px-3 py-2"
              title="The product's current selling price. Change it from the product, not the order."
            >
              Sell Price
            </div>
            <div role="columnheader" />
          </div>
        </div>

        <div role="rowgroup" className="divide-y divide-border">
          {rows.map(({ item, index }) => (
            <POItemLedgerRow
              key={item.id ?? item.product_id}
              item={item}
              index={index}
              product={productMap.get(item.product_id)}
              gridCols={gridCols}
              onUpdateItem={onUpdateItem}
              onRemoveItem={onRemoveItem}
              onEditProduct={onEditProduct}
              baseline={baseline}
              onRevertField={onRevertField}
              priceInsight={priceInsights?.get(item.product_id)}
              rebalance={branchRebalances?.get(item.product_id)}
              canViewCost={canViewCost}
              canTransfer={canTransfer}
              onRequestTransfer={onRequestTransfer}
            />
          ))}
          {rows.length === 0 && (
            <div role="row" className={`grid ${gridCols}`}>
              <div role="cell" className="col-span-full">
                {isFiltered ? (
                  <EmptyState
                    icon={Search}
                    title="No items on this order match that filter"
                    className="py-8"
                  />
                ) : (
                  <EmptyState
                    icon={Search}
                    title="Search above to add items to this order"
                    className="py-8"
                    action={onFocusSearch ? { label: "Search for an item", icon: Search, onClick: onFocusSearch } : undefined}
                  />
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
