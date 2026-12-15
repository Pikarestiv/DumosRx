"use client";

import { formatMetricCurrency } from "@/lib/utils";
import type { ReportSummaryItem } from "@/lib/utils/report-summary";

interface ReportSummaryStripProps {
  items: ReportSummaryItem[];
  currencyCode?: string;
}

function formatValue(item: ReportSummaryItem, currencyCode?: string) {
  if (item.value == null) return "Unknown";
  return item.format === "money"
    ? formatMetricCurrency(item.value, currencyCode)
    : Math.round(item.value).toLocaleString();
}

export function ReportSummaryStrip({ items, currencyCode }: ReportSummaryStripProps) {
  return (
    <dl className="grid grid-cols-2 lg:grid-cols-4 gap-2 lg:gap-0 lg:divide-x lg:divide-slate-200 dark:lg:divide-slate-800 lg:border-y lg:border-slate-200 dark:lg:border-slate-800">
      {items.map((item) => (
        <div
          key={item.label}
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 lg:rounded-none lg:border-0 lg:bg-transparent lg:px-6"
        >
          <dt className="text-[12.5px] text-muted-foreground">{item.label}</dt>
          <dd className="text-xl font-semibold tabular-nums mt-0.5">
            {formatValue(item, currencyCode)}
          </dd>
        </div>
      ))}
    </dl>
  );
}
