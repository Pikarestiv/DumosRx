import { MapPin, Pencil } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { ProductName } from "@/components/ui/product-name";
import { formatCurrency } from "@/lib/utils";
import { formatDateSafe } from "@/lib/utils/date-utils";
import type { AuditItem } from "./stock-audits";
import { isAuditItemCounted } from "./audit-derivations";
import { diffClassName } from "./audit-ledger-format";
import { AuditQtyStepper } from "./audit-qty-stepper";

interface AuditLedgerRowCellsProps {
  item: AuditItem;
  canEditProductCost: boolean;
  canEditProductPrice: boolean;
  canViewCost?: boolean;
  blindCount?: boolean;
  isReadOnly?: boolean;
  onUpdateItem: (id: string, patch: Partial<AuditItem>) => void;
  onCountRow: (id: string, countedQty?: number) => void;
  onClearCount: (id: string) => void;
  onEditCostPrice?: (productId: string) => void;
  onEditSellingPrice?: (productId: string) => void;
}

export function AuditLedgerRowCells({
  item,
  canEditProductCost,
  canEditProductPrice,
  canViewCost = true,
  blindCount = false,
  isReadOnly = false,
  onUpdateItem,
  onCountRow,
  onClearCount,
  onEditCostPrice,
  onEditSellingPrice,
}: AuditLedgerRowCellsProps) {
  const isCounted = isAuditItemCounted(item);
  const countedQty = item.countedQty ?? item.systemQty;
  const diffQty = countedQty - item.systemQty;
  const displayedCost = item.countedCostPrice ?? item.costPrice;
  const displayedSelling = item.countedSellingPrice ?? item.sellingPrice;
  const tickDisabled = isReadOnly || Boolean(item.isDeleted) || (blindCount && !isCounted);

  return (
    <>
      <div role="cell" className="px-3 py-2 sticky left-0 z-10 bg-card">
        <div className="flex items-center gap-2">
          <Checkbox
            checked={isCounted}
            disabled={tickDisabled}
            onCheckedChange={(checked) => {
              if (tickDisabled) return;
              if (checked === true) {
                onCountRow(item.id);
              } else {
                onClearCount(item.id);
                onUpdateItem(item.id, {
                  countedQty: undefined,
                  counted: false,
                });
              }
            }}
            aria-label={`Mark ${item.name} as counted`}
          />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <ProductName
                name={item.name}
                tooltipSuffix={item.sku}
                className="font-semibold text-foreground"
              />
              {item.isDeleted && (
                <span className="inline-block px-1.5 py-0.5 text-[10px] font-semibold rounded bg-destructive/10 text-destructive">
                  Deleted
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 flex-wrap text-[11px] text-muted-foreground/80">
              <span className="truncate">{item.sku}</span>
              {item.locations && item.locations.length > 0 && (
                <span className="inline-flex items-center gap-0.5 text-[10.5px] text-muted-foreground">
                  · <MapPin className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                  {item.locations.join(", ")}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      <div
        role="cell"
        className="px-2 py-1.5 text-right flex items-center justify-end"
      >
        <AuditQtyStepper
          item={item}
          blindCount={blindCount}
          isReadOnly={isReadOnly}
          compact
          onCountRow={onCountRow}
          onClearCount={onClearCount}
          onUpdateItem={onUpdateItem}
        />
      </div>

      {!blindCount && (
        <>
          <div
            role="cell"
            className="px-3 py-2 text-right text-foreground font-medium flex items-center justify-end"
          >
            {item.systemQty}
          </div>
          <div
            role="cell"
            className={`px-3 py-2 text-right font-semibold flex items-center justify-end ${diffClassName(diffQty, item.countedQty !== undefined)}`}
          >
            {item.countedQty === undefined
              ? "—"
              : diffQty > 0
                ? `+${diffQty}`
                : diffQty}
          </div>
        </>
      )}

      {canViewCost && (
        <div
          role="cell"
          className="px-2.5 py-2 text-right text-foreground font-medium flex items-center justify-end gap-1"
        >
          <div className="text-right">
            <span>
              {displayedCost !== undefined ? formatCurrency(displayedCost) : "-"}
            </span>
            {item.lastBoughtPrice != null && (item.activeBatchCount ?? 0) >= 2 && (
              <span className="block text-[10px] font-normal text-muted-foreground/70 leading-tight">
                Last: {formatCurrency(item.lastBoughtPrice)}
              </span>
            )}
          </div>
          {canEditProductCost && !isReadOnly && !item.isDeleted && onEditCostPrice && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`Edit cost price for ${item.name}`}
              className="h-6 w-6 pointer-coarse:size-8 shrink-0 text-muted-foreground hover:bg-primary hover:text-primary-foreground"
              onClick={() => onEditCostPrice(item.id)}
            >
              <Pencil className="w-3 h-3" aria-hidden="true" />
            </Button>
          )}
        </div>
      )}

      <div
        role="cell"
        className="px-2.5 py-2 text-right text-foreground font-medium flex items-center justify-end gap-1"
      >
        <span>
          {displayedSelling !== undefined ? formatCurrency(displayedSelling) : "-"}
        </span>
        {canEditProductPrice && !isReadOnly && !item.isDeleted && onEditSellingPrice && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Edit selling price for ${item.name}`}
            className="h-6 w-6 pointer-coarse:size-8 shrink-0 text-muted-foreground hover:bg-primary hover:text-primary-foreground"
            onClick={() => onEditSellingPrice(item.id)}
          >
            <Pencil className="w-3 h-3" aria-hidden="true" />
          </Button>
        )}
      </div>

      <div
        role="cell"
        className="px-3 py-2 text-right text-[11.5px] text-foreground font-medium flex items-center justify-end"
      >
        {item.lastAuditedAt
          ? formatDateSafe(item.lastAuditedAt, "dd/MM/yyyy HH:mm", "Unknown")
          : "Never"}
      </div>
    </>
  );
}
