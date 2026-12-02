"use client";

import { useMemo } from "react";
import { Search } from "lucide-react";
import { HintTooltip } from "@/components/ui/hint-tooltip";
import { EmptyState } from "@/components/ui/empty-state";
import { LAST_COST_HINT } from "@/lib/constants/cost-hints";
import type { POProduct } from "@/lib/db/queries/procurement";
import type { BranchRebalanceSuggestion, ProductSupplierPriceInsight } from "@/lib/db/queries/po-line-intelligence";
import type { RevertableField } from "./order-screen/po-draft-state";
import { POItemLedgerRow } from "./po-item-ledger-row";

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

const GRID_COLS = "grid-cols-[minmax(180px,1fr)_104px_124px_168px_128px_120px_110px_36px]";

const NEW_COST_HINT = "The cost you're actually paying this time. Leave blank to keep using the product's current cost.";

/** Keyed by product id once per render instead of a products.find() per row:
 * that scan was O(rows x catalog) on every keystroke in any row's input. */
export function useProductMap(products: POProduct[]) {
  return useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
}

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
            <div role="columnheader" className="text-right px-3 py-2">Received</div>
            <HintTooltip text={canViewCost ? `${NEW_COST_HINT} "Last cost" is ${LAST_COST_HINT.charAt(0).toLowerCase()}${LAST_COST_HINT.slice(1)}` : NEW_COST_HINT}>
              <div role="columnheader" tabIndex={0} className="text-right px-3 py-2">
                New Cost
              </div>
            </HintTooltip>
            <div role="columnheader" className="text-left px-3 py-2">Expiry</div>
            <div role="columnheader" className="text-left px-3 py-2">Lot/Batch</div>
            <div
              role="columnheader"
              className="text-right px-3 py-2"
              title="The product's current selling price. Change it from the product, not the order."
            >
              Sell Price
            </div>
            <div role="columnheader" className="text-right px-3 py-2">Total</div>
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
