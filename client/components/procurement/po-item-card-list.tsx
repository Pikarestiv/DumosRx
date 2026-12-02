"use client";

import React from "react";
import { Trash2, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { DatePickerInput } from "@/components/ui/date-picker-input";
import { EditableNumberCell } from "@/components/ui/editable-number-cell";
import { POSellPriceCell } from "./po-sell-price-cell";
import { PORevertableField } from "./po-was-marker";
import type { RevertableField } from "./order-screen/po-draft-state";
import { clampMoneyInput, getImmediateUnitCost, getLineTotal } from "./po-line-item-math";
import { useFormatCurrency } from "@/lib/hooks/use-format-currency";
import { useExpiryCountdown } from "@/lib/hooks/use-expiry-countdown";
import type { POProduct } from "@/lib/db/queries/procurement";
import { useProductMap, type POItemRow, type POLineItemDraft } from "./po-item-ledger-table";
import { ProductName } from "@/components/ui/product-name";
import { EditProductPencil } from "@/components/products/edit-product-pencil";
import { useHasTouchCapability } from "@/lib/hooks/use-has-touch-capability";
import { HintTooltip } from "@/components/ui/hint-tooltip";
import { CURRENT_COST_HINT } from "@/lib/constants/cost-hints";
import { cn } from "@/lib/utils";
import { POLineIntelligenceCues } from "./po-line-intelligence-cues";
import type {
  BranchRebalanceSuggestion,
  ProductSupplierPriceInsight,
} from "@/lib/db/queries/po-line-intelligence";
import { bulkUnitLabel } from "@/lib/utils/bulk-unit-label";

interface POItemCardListProps {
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

/** Memoised for the same reason as POItemLedgerRow: a keystroke in one
 * card's quantity must not re-render every other card. */
const POItemCard = React.memo(function POItemCard({
  item,
  index,
  product,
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
  const revertable = (field: RevertableField) => ({ item, field, baseline, onRevert: onRevertField });
  const countdown = useExpiryCountdown(item.expiry_date);
  const formatCurrency = useFormatCurrency();
  const hasTouchCapability = useHasTouchCapability();
  const currentCost = product?.cost_price ?? 0;
  const stock = product?.stock_quantity ?? 0;
  const effectiveUnitCost = getImmediateUnitCost(item, product?.units_per_bulk);
  const total = getLineTotal(item);

  return (
    <div className="group rounded-2xl border border-border bg-card p-3.5 shadow-sm space-y-3">
      <div className="flex justify-between items-start gap-2">
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex items-center gap-1.5 min-w-0">
            <ProductName
              name={item.product_name}
              className="font-semibold text-[14.5px] leading-snug line-clamp-2"
            />
            {onEditProduct && (
              <EditProductPencil
                productName={item.product_name}
                hasTouchCapability={hasTouchCapability}
                onClick={() => onEditProduct(item.product_id, "name")}
              />
            )}
          </div>
          <p className="text-[12px] text-muted-foreground">
            Stock: {stock}
            {canViewCost && (
              <>
                {" · "}
                <HintTooltip text={CURRENT_COST_HINT}>
                  <span tabIndex={0}>Current Cost</span>
                </HintTooltip>
                : {formatCurrency(currentCost)}
              </>
            )}
          </p>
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
        <Button
          type="button"
          variant="ghost"
          aria-label={`Remove ${item.product_name}`}
          className="h-7 w-7 p-0 pointer-coarse:size-8 pointer-coarse:-my-0.5 shrink-0 text-muted-foreground hover:text-destructive"
          onClick={() => onRemoveItem(index)}
        >
          <Trash2 className="w-3.5 h-3.5" />
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <div className="space-y-1">
          <Label className="text-[11.5px] font-medium text-muted-foreground">
            Received ({bulkUnitLabel(item.bulk_unit)})
          </Label>
          <PORevertableField {...revertable("bulk_quantity")}>
            {(edited) => (
              <EditableNumberCell
                value={item.bulk_quantity}
                onCommit={(val) => onUpdateItem(index, { bulk_quantity: val })}
                parse={(raw) => parseInt(raw, 10)}
                min={0}
                widthClassName="w-full"
                className={edited}
                ariaLabel={`Received for ${item.product_name}`}
              />
            )}
          </PORevertableField>
        </div>
        <div className="space-y-1">
          <Label className="text-[11.5px] font-medium text-muted-foreground">
            New cost
          </Label>
          <PORevertableField {...revertable("cost_price_override")}>
            {(edited) => (
              <Input
                type="number"
                min={0}
                step="any"
                className={edited}
                aria-label={`New Cost for ${item.product_name}`}
                placeholder={canViewCost ? formatCurrency(currentCost) : undefined}
                value={item.cost_price_override ?? ""}
                onChange={(e) =>
                  onUpdateItem(index, {
                    cost_price_override: clampMoneyInput(e.target.value),
                  })
                }
              />
            )}
          </PORevertableField>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2.5 rounded-xl bg-muted/35 p-2.5">
        <div className="space-y-1">
          <Label className="text-[11px] font-medium text-muted-foreground">
            Lot/Batch (Optional)
          </Label>
          <PORevertableField {...revertable("lot_number")}>
            {(edited) => (
              <Input
                aria-label={`Lot or batch number for ${item.product_name}`}
                placeholder="e.g. BATCH-123"
                className={cn("bg-background", edited)}
                value={item.lot_number || ""}
                onChange={(e) => onUpdateItem(index, { lot_number: e.target.value })}
              />
            )}
          </PORevertableField>
        </div>
        <div className="space-y-1">
          <Label className="text-[11px] font-medium text-muted-foreground">
            Expiry (Optional)
          </Label>
          <PORevertableField {...revertable("expiry_date")}>
            {(edited) => (
              <DatePickerInput
                value={item.expiry_date}
                onChange={(val) => onUpdateItem(index, { expiry_date: val })}
                ariaLabel={`Expiry date for ${item.product_name}`}
                placeholder="Select"
                inputClassName={cn("bg-background", edited)}
                disablePast
                fromYear={new Date().getFullYear()}
                toYear={new Date().getFullYear() + 15}
              />
            )}
          </PORevertableField>
          {countdown && (
            <p className={cn("text-[11px] tabular-nums", countdown.urgent ? "text-destructive" : "text-muted-foreground")}>
              <span aria-hidden>{countdown.text}</span>
              <span className="sr-only">{countdown.description}</span>
            </p>
          )}
        </div>
      </div>

      <div className="rounded-xl bg-muted/50 px-3 py-2 flex items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="text-[11px] font-medium text-muted-foreground">
            Sell Price
          </div>
          <POSellPriceCell
            productName={item.product_name}
            sellingPrice={product?.selling_price}
            unitCost={effectiveUnitCost}
            previousCost={product?.cost_price}
            onEditProduct={onEditProduct ? () => onEditProduct(item.product_id, "sellingPrice") : undefined}
            align="start"
          />
        </div>
        <div className="text-right shrink-0 space-y-0.5">
          <div className="text-[11px] font-medium text-muted-foreground">Total</div>
          <div className="text-[15px] font-bold text-foreground tabular-nums">
            {formatCurrency(total)}
          </div>
        </div>
      </div>
    </div>
  );
});

/** Phone-width equivalent of POItemLedgerTable: same fields, one card per
 * item instead of table columns — the ledger's columns are too cramped to
 * use even with horizontal scroll below 640px, same reasoning as
 * ReceiveItemCard in receive-po-panel.tsx. */
export function POItemCardList({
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
}: POItemCardListProps) {
  const productMap = useProductMap(products);

  if (rows.length === 0) {
    return (
      <div className="border border-border rounded-xl">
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
    );
  }

  return (
    <div className="space-y-3">
      {rows.map(({ item, index }) => (
        <POItemCard
          key={item.id ?? item.product_id}
          item={item}
          index={index}
          product={productMap.get(item.product_id)}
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
    </div>
  );
}
