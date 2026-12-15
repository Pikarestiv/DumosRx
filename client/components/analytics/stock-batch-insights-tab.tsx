"use client";

import Link from "next/link";
import type { CategoryDistributionItem } from "@/lib/types/analytics";
import { cn } from "@/lib/utils";
import { useDisplayName } from "@/lib/hooks/use-uppercase-display";
import { formatReportMoney } from "@/lib/utils/report-cell-format";
import { formatDateSafe, parseLocalDateOnly } from "@/lib/utils/date-utils";
import { InsightCard, KpiRow, isAllUncategorized, type Kpi } from "./kpi-row";

type Row = Record<string, unknown>;

interface StockBatchInsightsTabProps {
  kpis: Kpi[];
  restock: Row[];
  expiringSoon: Row[];
  salesByCategory: CategoryDistributionItem[];
  currencyCode?: string;
}

const CHIP = {
  bad: "bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-300",
  warn: "bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300",
} as const;

export function restockLine(row: Row): { detail: string; chip: string; tone: keyof typeof CHIP } {
  const inStock = Number(row["In Stock"]) || 0;
  const reorder = Number(row["Reorder Level"]) || 0;
  const unit = String(row.Unit ?? "units").toLowerCase();
  if (inStock < 0) return { detail: `Sold ${-inStock} ${unit} more than were recorded in stock`, chip: "Oversold", tone: "bad" };
  if (inStock === 0) return { detail: reorder > 0 ? `0 left · reorder at ${reorder}` : "0 left", chip: "Out of stock", tone: "bad" };
  return { detail: `${inStock} left · reorder at ${reorder}`, chip: "Low", tone: "warn" };
}

function ListRow({ title, detail, chip, tone }: { title: string; detail: string; chip: string; tone: keyof typeof CHIP }) {
  return (
    <li className="flex items-start justify-between gap-3 py-2.5">
      <div className="min-w-0">
        <p className="text-[13.5px] font-medium truncate">{title}</p>
        <p className="text-[12px] text-muted-foreground">{detail}</p>
      </div>
      <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11.5px] font-semibold", CHIP[tone])}>{chip}</span>
    </li>
  );
}

export function StockBatchInsightsTab({ kpis, restock, expiringSoon, salesByCategory, currencyCode }: StockBatchInsightsTabProps) {
  const displayName = useDisplayName();
  const categories = salesByCategory.filter((c) => c.value > 0);
  const showCategories = categories.length > 0 && !isAllUncategorized(categories.map((c) => c.name));
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
      <KpiRow kpis={kpis} />
      <InsightCard title="Needs restocking" sub="Out of stock, or at the reorder level.">
        {restock.length === 0 ? (
          <p className="py-6 text-center text-[13px] text-muted-foreground">Nothing is out of stock or at its reorder level.</p>
        ) : (
          <ul className="divide-y divide-slate-200 dark:divide-slate-800">
            {restock.slice(0, 8).map((row) => (
              <ListRow key={String(row.Product)} title={displayName(String(row.Product))} {...restockLine(row)} />
            ))}
          </ul>
        )}
        <Link href="/reports?tab=reports&report=low_stock" className="mt-2 inline-block text-[12.5px] font-medium text-primary hover:underline">
          Low stock & reorder report
        </Link>
      </InsightCard>
      <InsightCard title="Expiring soon" sub="Sell, return or write these off first.">
        {expiringSoon.length === 0 ? (
          <p className="py-6 text-center text-[13px] text-muted-foreground">Nothing in stock expires in the next 60 days.</p>
        ) : (
          <ul className="divide-y divide-slate-200 dark:divide-slate-800">
            {expiringSoon.slice(0, 8).map((row) => {
              const days = Number(row["Days Left"]);
              return (
                <ListRow
                  key={`${row.Product}-${row.Batch}`}
                  title={displayName(String(row.Product))}
                  detail={`Batch ${row.Batch ?? "—"} · ${row.Qty} units · ${formatDateSafe(parseLocalDateOnly(String(row["Expiry Date"])), "dd/MM/yyyy", "")}`}
                  chip={days < 0 ? "Expired" : `${days} day${days === 1 ? "" : "s"}`}
                  tone={days < 30 ? "bad" : "warn"}
                />
              );
            })}
          </ul>
        )}
        <Link href="/reports?tab=reports&report=near_expiry" className="mt-2 inline-block text-[12.5px] font-medium text-primary hover:underline">
          Near-expiry report
        </Link>
      </InsightCard>
      <InsightCard title="Sales by category" className="lg:col-span-2">
        {showCategories ? (
          <ul className="space-y-2">
            {categories.map((c) => (
              <li key={c.name} className="flex justify-between text-[13px]">
                <span>{c.name}</span>
                <span className="tabular-nums font-semibold">{formatReportMoney(c.value, currencyCode)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[13px] text-muted-foreground">
            Every product is still Uncategorized, so a category breakdown would be one bar. Assign categories in Inventory to see where your money sits.
          </p>
        )}
      </InsightCard>
    </div>
  );
}
