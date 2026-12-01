import { MapPin, Pencil } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { ProductName } from "@/components/ui/product-name";
import { formatCurrency } from "@/lib/utils";
import { formatDateSafe } from "@/lib/utils/date-utils";
import type { AuditItem } from "./stock-audits";
import { isAuditItemCounted } from "./audit-derivations";
import { diffClassName, formatDiffCurrency } from "./audit-ledger-format";
import { AuditQtyStepper } from "./audit-qty-stepper";

interface AuditMobileCardProps {
  item: AuditItem;
  canEditProductCost: boolean;
  canEditProductPrice: boolean;
  canViewCost: boolean;
  blindCount?: boolean;
  highlighted?: boolean;
  isReadOnly: boolean;
  onUpdateItem: (id: string, patch: Partial<AuditItem>) => void;
  onCountRow: (id: string, countedQty?: number) => void;
  onClearCount: (id: string) => void;
  onEditCostPrice?: (productId: string) => void;
  onEditSellingPrice?: (productId: string) => void;
}

export function AuditMobileCard({
  item,
  canEditProductCost,
  canEditProductPrice,
  canViewCost,
  blindCount = false,
  highlighted = false,
  isReadOnly,
  onUpdateItem,
  onCountRow,
  onClearCount,
  onEditCostPrice,
  onEditSellingPrice,
}: AuditMobileCardProps) {
  const isCounted = isAuditItemCounted(item);
  const countedQty = item.countedQty ?? item.systemQty;
  const diffQty = countedQty - item.systemQty;
  const displayedCost = item.countedCostPrice ?? item.costPrice;
  const displayedSelling = item.countedSellingPrice ?? item.sellingPrice;
  const diffCost = item.costPrice !== undefined ? diffQty * item.costPrice : 0;
  const diffSelling =
    item.sellingPrice !== undefined ? diffQty * item.sellingPrice : 0;
  const tickDisabled = isReadOnly || Boolean(item.isDeleted) || (blindCount && !isCounted);

  const cardHighlight = highlighted
    ? "border-primary ring-2 ring-primary/30 bg-primary/[0.04]"
    : !isCounted
      ? "border-border"
      : blindCount
        ? "border-primary/40 bg-primary/[0.03]"
        : diffQty === 0
          ? "border-emerald-500/40 bg-emerald-500/[0.03]"
          : "border-destructive/40 bg-destructive/[0.03]";

  return (
    <div className={`rounded-2xl border bg-card p-3.5 space-y-3 transition-colors ${cardHighlight}`}>
      <div className="flex items-start gap-2.5">
        <div className="pt-0.5">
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
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <ProductName
              name={item.name}
              tooltipSuffix={item.sku}
              className="font-semibold text-[14px] leading-snug text-foreground break-words"
            />
            {item.isDeleted && (
              <span className="inline-block px-1.5 py-0.5 text-[10px] font-semibold rounded bg-destructive/10 text-destructive">
                Deleted
              </span>
            )}
          </div>
          <div className="text-[11px] text-muted-foreground/80 mt-0.5 break-words">
            {item.sku ? `${item.sku} · ` : ""}
            Last counted{" "}
            {item.lastAuditedAt
              ? formatDateSafe(item.lastAuditedAt, "dd/MM/yyyy HH:mm", "Unknown")
              : "Never"}
          </div>
          {item.locations && item.locations.length > 0 && (
            <div className="inline-flex items-center gap-1 text-[11px] text-muted-foreground mt-0.5">
              <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>{item.locations.join(", ")}</span>
            </div>
          )}
        </div>
        <span
          className={`shrink-0 text-[12px] font-bold px-2 py-0.5 rounded-md bg-muted/60 ${
            blindCount
              ? isCounted
                ? "text-primary"
                : "text-muted-foreground"
              : diffClassName(diffQty, item.countedQty !== undefined)
          }`}
        >
          {blindCount
            ? isCounted
              ? "Counted"
              : "Pending"
            : item.countedQty === undefined
              ? "Pending"
              : diffQty > 0
                ? `+${diffQty}`
                : diffQty === 0
                  ? "Match"
                  : diffQty}
        </span>
      </div>

      <div
        className={`grid ${blindCount ? "grid-cols-1" : "grid-cols-2"} gap-3 rounded-xl bg-muted/40 p-2.5 items-center`}
      >
        {!blindCount && (
          <div>
            <div className="text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
              System Qty
            </div>
            <div className="text-[16px] font-bold text-foreground mt-0.5">
              {item.systemQty}
            </div>
          </div>
        )}
        <div>
          <div className="text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground mb-1">
            Counted Qty
          </div>
          <AuditQtyStepper
            item={item}
            blindCount={blindCount}
            isReadOnly={isReadOnly}
            onCountRow={onCountRow}
            onClearCount={onClearCount}
            onUpdateItem={onUpdateItem}
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-x-3 gap-y-2 pt-2 border-t border-border/60 text-xs">
        {canViewCost && (
          <div>
            <div className="text-[10.5px] font-medium uppercase tracking-wide text-muted-foreground">
              Avg. Cost Price
            </div>
            <div className="mt-1 flex items-center gap-1">
              <span className="font-medium text-foreground">
                {displayedCost !== undefined ? formatCurrency(displayedCost) : "-"}
              </span>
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
            {item.lastBoughtPrice != null && (item.activeBatchCount ?? 0) >= 2 && (
              <div className="text-[10.5px] text-muted-foreground/75">
                Last: {formatCurrency(item.lastBoughtPrice)}
              </div>
            )}
            {!blindCount && item.costPrice !== undefined && diffQty !== 0 && (
              <div className={`text-[11px] font-semibold mt-0.5 ${diffClassName(diffCost, true)}`}>
                Diff: {formatDiffCurrency(diffCost)}
              </div>
            )}
          </div>
        )}

        <div>
          <div className="text-[10.5px] font-medium uppercase tracking-wide text-muted-foreground">
            Selling Price
          </div>
          <div className="mt-1 flex items-center gap-1">
            <span className="font-medium text-foreground">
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
          {!blindCount && item.sellingPrice !== undefined && diffQty !== 0 && (
            <div className={`text-[11px] font-semibold mt-0.5 ${diffClassName(diffSelling, true)}`}>
              Diff: {formatDiffCurrency(diffSelling)}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
