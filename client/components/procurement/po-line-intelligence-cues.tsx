import { ArrowLeftRight, Sparkles, Tag } from "lucide-react";
import { useFormatCurrency } from "@/lib/hooks/use-format-currency";
import {
  formatSupplierPriceComparison,
  type BranchRebalanceSuggestion,
  type ProductSupplierPriceInsight,
} from "@/lib/db/queries/po-line-intelligence";

interface POLineIntelligenceCuesProps {
  priceInsight?: ProductSupplierPriceInsight;
  rebalance?: BranchRebalanceSuggestion;
  canViewCost: boolean;
  canTransfer: boolean;
  onRequestTransfer?: (rebalance: BranchRebalanceSuggestion) => void;
}

export function POLineIntelligenceCues({
  priceInsight,
  rebalance,
  canViewCost,
  canTransfer,
  onRequestTransfer,
}: POLineIntelligenceCuesProps) {
  const formatCurrency = useFormatCurrency();
  const showPrice = canViewCost && Boolean(priceInsight?.comparisonQuote);
  const showRebalance = Boolean(rebalance);

  if (!showPrice && !showRebalance) return null;

  return (
    <div className="mt-1 flex flex-col gap-1">
      {showPrice && priceInsight && (
        <div
          className={`inline-flex items-center gap-1 text-[11px] leading-snug ${
            priceInsight.hasCheaperAlternative
              ? "font-medium text-amber-700 dark:text-amber-400"
              : "text-muted-foreground"
          }`}
        >
          <Tag className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span>{formatSupplierPriceComparison(priceInsight, formatCurrency)}</span>
        </div>
      )}

      {showRebalance && rebalance && (
        <div className="inline-flex items-center gap-1.5 flex-wrap text-[11px] rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-emerald-900 dark:text-emerald-300">
          <Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span>
            {rebalance.sourceStoreName} has{" "}
            <strong>{rebalance.availableQty}</strong> units{" "}
            {rebalance.expiringIn60dQty > 0
              ? `(${rebalance.expiringIn60dQty} expiring in 60d)`
              : "(slow-moving)"}
          </span>
          {canTransfer && onRequestTransfer && (
            <button
              type="button"
              onClick={() => onRequestTransfer(rebalance)}
              className="inline-flex items-center gap-1 font-bold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
            >
              <ArrowLeftRight className="h-3 w-3" aria-hidden="true" />
              1-click Transfer
            </button>
          )}
        </div>
      )}
    </div>
  );
}
