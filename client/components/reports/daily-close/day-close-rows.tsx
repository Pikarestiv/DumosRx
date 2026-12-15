"use client";

import { ChevronRight } from "lucide-react";
import { formatMetricCurrency } from "@/lib/utils";
import { formatDateSafe, parseLocalDateOnly } from "@/lib/utils/date-utils";
import type { DayCloseSummary } from "@/lib/db/queries/day-close-summaries";

interface DayCloseRowsProps {
  days: DayCloseSummary[];
  currencyCode?: string;
  onOpen: (day: string) => void;
}

const COLUMNS = "lg:grid-cols-[1.4fr_0.7fr_1fr_1fr_1fr_1.6fr_auto]";

export function DayCloseRows({ days, currencyCode, onOpen }: DayCloseRowsProps) {
  const money = (value: number) => formatMetricCurrency(value, currencyCode);
  return (
    <div className="lg:border lg:border-slate-200 lg:dark:border-slate-800 lg:rounded-xl overflow-hidden">
      <div
        aria-hidden
        className={`hidden lg:grid ${COLUMNS} gap-3 bg-muted/40 px-4 py-2 text-[11px] font-semibold uppercase text-muted-foreground`}
      >
        <span>Date</span>
        <span className="text-right">Sales</span>
        <span className="text-right">Total</span>
        <span className="text-right">Cash taken</span>
        <span className="text-right">Refunds</span>
        <span>Sold by</span>
        <span className="w-4" />
      </div>
      <ul className="space-y-2 lg:space-y-0 lg:divide-y lg:divide-slate-200 lg:dark:divide-slate-800">
        {days.map((day) => (
          <li key={day.day}>
            <button
              type="button"
              onClick={() => onOpen(day.day)}
              aria-label={`Open ${formatDateSafe(parseLocalDateOnly(day.day), "EEEE dd/MM/yyyy")}`}
              className={`w-full text-left grid grid-cols-2 ${COLUMNS} gap-x-3 gap-y-1 items-center rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 text-[13px] hover:bg-muted/40 transition-colors lg:rounded-none lg:border-0 lg:bg-transparent lg:dark:bg-transparent`}
            >
              <span className="font-medium">
                {formatDateSafe(parseLocalDateOnly(day.day), "EEE dd/MM/yyyy")}
              </span>
              <span className="text-right tabular-nums lg:order-none">
                <span className="lg:hidden text-muted-foreground">Total </span>
                <span className="lg:hidden font-semibold">{money(day.totalSales)}</span>
                <span className="hidden lg:inline">{day.transactions}</span>
              </span>
              <span className="hidden lg:block text-right tabular-nums font-semibold">{money(day.totalSales)}</span>
              <span className="text-muted-foreground lg:text-foreground lg:text-right tabular-nums">
                <span className="lg:hidden">Cash </span>
                {money(day.cashTaken)}
              </span>
              <span className="text-right tabular-nums text-muted-foreground lg:text-foreground">
                <span className="lg:hidden">Refunds </span>
                {money(day.refunds)}
              </span>
              <span className="col-span-2 lg:col-span-1 text-[12.5px] text-muted-foreground truncate">
                {day.transactions} sale{day.transactions === 1 ? "" : "s"}
                {day.staff.length > 0 ? ` · ${day.staff.join(", ")}` : ""}
              </span>
              <ChevronRight className="hidden lg:block h-4 w-4 text-muted-foreground" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
