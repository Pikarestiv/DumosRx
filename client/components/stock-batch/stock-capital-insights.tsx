"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Clock, Hourglass, PackageX, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BatchRecallTraceDialog } from "./batch-recall-trace-dialog";
import { queryKeys } from "@/lib/query-keys";
import {
  getDeadStockExposure,
  getWillExpireBeforeSold,
  type DeadStockWindowDays,
} from "@/lib/db/queries/stock-velocity-insights";
import { useStore } from "@/lib/context/store-context";
import { useHasPermission } from "@/lib/hooks/use-permissions";
import { useStockVisibility } from "@/lib/hooks/use-stock-visibility";
import { formatCurrency } from "@/lib/utils";
import { formatDateSafe } from "@/lib/utils/date-utils";
import { ProductName } from "@/components/ui/product-name";

interface StockCapitalInsightsProps {
  onSelectProduct: (
    productId: string,
    options?: { tab?: string; batchId?: string },
  ) => void;
}

const WINDOWS: DeadStockWindowDays[] = [30, 60, 90];

export function StockCapitalInsights({
  onSelectProduct,
}: StockCapitalInsightsProps) {
  const { storeProfile } = useStore();
  const canViewCost = useHasPermission("view_cost_fields");
  const { canSeeQuantities } = useStockVisibility();
  const [activeView, setActiveView] = useState<"dead_stock" | "expiry_velocity">("dead_stock");
  const [windowDays, setWindowDays] = useState<DeadStockWindowDays>(30);
  const [recallOpen, setRecallOpen] = useState(false);

  const money = (amount: number) => formatCurrency(amount, storeProfile?.currency);

  const { data: deadStock, isLoading: loadingDead } = useQuery({
    ...queryKeys.stockBatches.deadStock(windowDays),
    queryFn: () => getDeadStockExposure(windowDays),
  });

  const { data: expiryRisk, isLoading: loadingRisk } = useQuery({
    ...queryKeys.stockBatches.expiryVelocityRisk(180),
    queryFn: () => getWillExpireBeforeSold(180),
  });

  const deadSummaryValue = canViewCost
    ? deadStock?.trappedCostValue ?? 0
    : deadStock?.trappedRetailValue ?? 0;
  const expirySummaryValue = canViewCost
    ? expiryRisk?.atRiskCostValue ?? 0
    : expiryRisk?.atRiskRetailValue ?? 0;

  const header = (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div>
        <h2 className="text-[15px] font-semibold text-foreground">
          Cash Trapped &amp; Expiry Velocity
        </h2>
        <p className="text-[12px] text-muted-foreground">
          Zero-sale dead stock and batches projected to expire before your 30-day sales pace clears them.
        </p>
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setRecallOpen(true)}
          className="h-8 gap-1.5 text-[12px]"
        >
          <ShieldAlert className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
          Batch Recall Lookup
        </Button>
        <div className="inline-flex rounded-xl border border-border bg-muted/40 p-1 self-start">
          <button
            type="button"
            aria-pressed={activeView === "dead_stock"}
            onClick={() => setActiveView("dead_stock")}
            className={`px-3 py-1.5 rounded-lg text-[12px] font-semibold transition-colors ${
              activeView === "dead_stock"
                ? "bg-card text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Dead Stock ({deadStock?.totalItems ?? 0})
          </button>
          <button
            type="button"
            aria-pressed={activeView === "expiry_velocity"}
            onClick={() => setActiveView("expiry_velocity")}
            className={`px-3 py-1.5 rounded-lg text-[12px] font-semibold transition-colors ${
              activeView === "expiry_velocity"
                ? "bg-card text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Will Expire Before Sold ({expiryRisk?.totalBatches ?? 0})
          </button>
        </div>
      </div>
    </div>
  );

  const deadStockSlice = deadStock?.items.slice(0, 10) ?? [];
  const expiryRiskSlice = expiryRisk?.items.slice(0, 10) ?? [];

  return (
    <section
      aria-label="Working capital and expiry velocity insights"
      className="flex flex-col"
    >
      <div className="md:hidden mb-3">{header}</div>

      <div className="border-0 md:border md:border-border bg-transparent md:bg-card rounded-none md:rounded-2xl p-0 md:p-5 space-y-4">
        <div className="hidden md:block">{header}</div>

      {activeView === "dead_stock" ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-500/25 bg-amber-500/[0.06] px-4 py-3">
            <div className="flex items-center gap-2.5">
              <PackageX className="h-5 w-5 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wide text-amber-800 dark:text-amber-300">
                  {canViewCost ? "Cash Trapped (At Cost)" : "Retail Value Trapped"} · 0 Sales in {windowDays}d
                </div>
                <div className="text-[17px] font-bold text-foreground">
                  {money(deadSummaryValue)}{" "}
                  <span className="text-[12px] font-normal text-muted-foreground">
                    across {deadStock?.totalItems ?? 0} item{deadStock?.totalItems === 1 ? "" : "s"}
                    {canSeeQuantities ? ` (${deadStock?.totalUnits ?? 0} units)` : ""}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1">
              {WINDOWS.map((days) => (
                <Button
                  key={days}
                  type="button"
                  size="sm"
                  variant={windowDays === days ? "default" : "outline"}
                  aria-pressed={windowDays === days}
                  onClick={() => setWindowDays(days)}
                  className="h-7 px-2.5 text-[11.5px]"
                >
                  {days}d
                </Button>
              ))}
            </div>
          </div>

          {loadingDead ? (
            <div className="py-6 text-center text-xs text-muted-foreground">
              Calculating dead stock exposure...
            </div>
          ) : deadStockSlice.length === 0 ? (
            <div className="py-6 text-center text-xs text-muted-foreground rounded-xl border border-border bg-card md:border-0 md:bg-transparent">
              No active stock has sat with zero sales for {windowDays} days.
            </div>
          ) : (
            <div className="flex flex-col gap-2 md:gap-0 md:max-h-[280px] md:overflow-y-auto md:pr-1">
              {deadStockSlice.map((item, idx) => (
                <button
                  key={item.productId}
                  type="button"
                  onClick={() => onSelectProduct(item.productId)}
                  className={`w-full flex items-center justify-between gap-3 p-3 md:py-2.5 md:px-2 rounded-xl md:rounded-none border md:border-0 border-border bg-card md:bg-transparent hover:bg-muted/50 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    idx !== deadStockSlice.length - 1 ? "md:border-b md:border-border" : ""
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold text-foreground truncate">
                      <ProductName name={item.productName} />
                    </div>
                    <div className="text-[11px] text-muted-foreground">
                      {canSeeQuantities ? `${item.onHandQty} ${item.baseUnit} on hand · ` : ""}
                      Last sold:{" "}
                      {item.lastSoldAt
                        ? formatDateSafe(item.lastSoldAt, "dd/MM/yyyy", "Never")
                        : "Never"}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-[13px] font-bold text-amber-700 dark:text-amber-400">
                      {money(canViewCost ? item.trappedCostValue : item.trappedRetailValue)}
                    </div>
                    <div className="text-[10.5px] text-muted-foreground">
                      {canViewCost ? "at cost" : "retail"}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-destructive/25 bg-destructive/[0.05] px-4 py-3">
            <div className="flex items-center gap-2.5">
              <Hourglass className="h-5 w-5 text-destructive shrink-0" aria-hidden="true" />
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wide text-destructive">
                  {canViewCost ? "Projected Expiry Loss (At Cost)" : "Projected Retail Value At Risk"} · Next 180d
                </div>
                <div className="text-[17px] font-bold text-foreground">
                  {money(expirySummaryValue)}{" "}
                  <span className="text-[12px] font-normal text-muted-foreground">
                    across {expiryRisk?.totalBatches ?? 0} batch{expiryRisk?.totalBatches === 1 ? "" : "es"}
                    {canSeeQuantities ? ` (${expiryRisk?.totalAtRiskUnits ?? 0} unsold units)` : ""}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {loadingRisk ? (
            <div className="py-6 text-center text-xs text-muted-foreground">
              Comparing batch expiry dates against 30-day sales velocity...
            </div>
          ) : expiryRiskSlice.length === 0 ? (
            <div className="py-6 text-center text-xs text-muted-foreground rounded-xl border border-border bg-card md:border-0 md:bg-transparent">
              Every expiring batch in the next 180 days is on pace to sell out before expiry.
            </div>
          ) : (
            <div className="flex flex-col gap-2 md:gap-0 md:max-h-[280px] md:overflow-y-auto md:pr-1">
              {expiryRiskSlice.map((item, idx) => (
                <button
                  key={item.batchId}
                  type="button"
                  onClick={() =>
                    onSelectProduct(item.productId, {
                      tab: "batches",
                      batchId: item.batchId,
                    })
                  }
                  className={`w-full flex items-center justify-between gap-3 p-3 md:py-2.5 md:px-2 rounded-xl md:rounded-none border md:border-0 border-border bg-card md:bg-transparent hover:bg-muted/50 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    idx !== expiryRiskSlice.length - 1 ? "md:border-b md:border-border" : ""
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[13px] font-semibold text-foreground truncate">
                        <ProductName name={item.productName} />
                      </span>
                      <span className="text-[11px] font-medium px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                        Lot {item.batchNumber}
                      </span>
                    </div>
                    <div className="text-[11px] text-muted-foreground flex items-center gap-1.5 flex-wrap mt-0.5">
                      <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>
                        Expires {formatDateSafe(item.expiryDate, "dd/MM/yyyy", item.expiryDate)} ({item.daysUntilExpiry}d)
                      </span>
                      <span>· 30d sold: {item.soldLast30Days}</span>
                      {canSeeQuantities && (
                        <span className="font-medium text-destructive">
                          · {item.atRiskUnits} of {item.batchQuantity} {item.baseUnit} projected unsold
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="inline-flex items-center gap-1 text-[13px] font-bold text-destructive">
                      <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                      {money(canViewCost ? item.atRiskCostValue : item.atRiskRetailValue)}
                    </div>
                    <div className="text-[10.5px] text-muted-foreground">
                      at risk
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      </div>
      {recallOpen && (
        <BatchRecallTraceDialog
          open={recallOpen}
          onOpenChange={setRecallOpen}
        />
      )}
    </section>
  );
}
