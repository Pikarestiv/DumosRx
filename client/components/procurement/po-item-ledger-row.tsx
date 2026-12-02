"use client";

import React, { useId } from "react";
import { Trash2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { DatePickerInput } from "@/components/ui/date-picker-input";
import { EditableNumberCell } from "@/components/ui/editable-number-cell";
import { ProductName } from "@/components/ui/product-name";
import { EditProductPencil } from "@/components/products/edit-product-pencil";
import { useHasTouchCapability } from "@/lib/hooks/use-has-touch-capability";
import { useFormatCurrency } from "@/lib/hooks/use-format-currency";
import { useExpiryCountdown } from "@/lib/hooks/use-expiry-countdown";
import { cn } from "@/lib/utils";
import type { POProduct } from "@/lib/db/queries/procurement";
import type { BranchRebalanceSuggestion, ProductSupplierPriceInsight } from "@/lib/db/queries/po-line-intelligence";
import type { RevertableField } from "./order-screen/po-draft-state";
import type { POLineItemDraft } from "./po-item-ledger-table";
import { POSellPriceCell } from "./po-sell-price-cell";
import { PORevertableField } from "./po-was-marker";
import { POFieldCaption } from "./po-field-caption";
import { POLineIntelligenceCues } from "./po-line-intelligence-cues";
import { clampMoneyInput, getImmediateUnitCost, getLineTotal } from "./po-line-item-math";
import { bulkUnitLabel } from "@/lib/utils/bulk-unit-label";

// Memoised so editing one line's quantity re-renders that line only, not every other line's inputs, date picker and price…
// Rationale: docs/CLIENT_COMMENTS.md#block-components-procurement-po-item-ledger-table-tsx-L57
export const POItemLedgerRow = React.memo(function POItemLedgerRow({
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
  const revertable = (field: RevertableField) => ({ item, field, baseline, onRevert: onRevertField });
  const uid = useId();
  const countdown = useExpiryCountdown(item.expiry_date);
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
            tooltipSuffix={`${bulkUnitLabel(item.bulk_unit)}(s)`}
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
        <div className="text-[11px] text-muted-foreground/70">{bulkUnitLabel(item.bulk_unit)}(s)</div>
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

      <div role="cell" className="px-3 py-2 flex flex-col items-end">
        <PORevertableField {...revertable("bulk_quantity")}>
          {(edited) => (
            <EditableNumberCell
              value={item.bulk_quantity}
              onCommit={(val) => onUpdateItem(index, { bulk_quantity: val })}
              parse={(raw) => parseInt(raw, 10)}
              min={0}
              widthClassName="w-20"
              className={edited}
              ariaLabel={`Received for ${item.product_name}`}
              ariaDescribedBy={`${uid}-stock`}
            />
          )}
        </PORevertableField>
        <POFieldCaption id={`${uid}-stock`} text={`Stock ${stock}`} description={`Stock on hand ${stock}`} />
      </div>

      <div role="cell" className="px-3 py-2 flex flex-col items-end">
        <PORevertableField {...revertable("cost_price_override")}>
          {(edited) => (
            <Input
              type="number"
              min={0}
              step="any"
              className={cn("w-24 text-right", edited)}
              aria-label={`New Cost for ${item.product_name}`}
              aria-describedby={canViewCost ? `${uid}-cost` : undefined}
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
        {canViewCost ? (
          <POFieldCaption
            id={`${uid}-cost`}
            text={`Last cost ${formatCurrency(currentCost)}`}
            description={`Last cost, from your most recent batch: ${formatCurrency(currentCost)}`}
          />
        ) : (
          <POFieldCaption />
        )}
      </div>

      <div role="cell" className="px-3 py-2">
        <PORevertableField {...revertable("expiry_date")}>
          {(edited) => (
            <DatePickerInput
              value={item.expiry_date}
              onChange={(val) => onUpdateItem(index, { expiry_date: val })}
              ariaLabel={`Expiry date for ${item.product_name}`}
              ariaDescribedBy={countdown ? `${uid}-expiry` : undefined}
              inputClassName={edited}
              placeholder="Select"
              disablePast
              fromYear={new Date().getFullYear()}
              toYear={new Date().getFullYear() + 15}
            />
          )}
        </PORevertableField>
        <POFieldCaption
          id={`${uid}-expiry`}
          text={countdown?.text}
          description={countdown?.description}
          tone={countdown?.urgent ? "warning" : undefined}
        />
      </div>
      <div role="cell" className="px-3 py-2">
        <PORevertableField {...revertable("lot_number")}>
          {(edited) => (
            <Input
              className={cn("min-w-24", edited)}
              aria-label={`Lot or batch number for ${item.product_name}`}
              placeholder="e.g. BATCH-123"
              value={item.lot_number || ""}
              onChange={(e) => onUpdateItem(index, { lot_number: e.target.value })}
            />
          )}
        </PORevertableField>
        <POFieldCaption />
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

      <div role="cell" className="px-3 py-2 text-right font-semibold text-foreground tabular-nums">
        {formatCurrency(total)}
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
