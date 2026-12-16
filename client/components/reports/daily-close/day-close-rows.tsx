"use client";

import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatDateSafe, parseLocalDateOnly } from "@/lib/utils/date-utils";
import { formatReportMoney } from "@/lib/utils/report-cell-format";
import type { DayCloseSummary } from "@/lib/db/queries/day-close-summaries";

interface DayCloseRowsProps {
  days: DayCloseSummary[];
  today: string;
  currencyCode?: string;
  onOpen: (day: string) => void;
}

const MONEY_COLUMNS = [
  ["totalSales", "Total"],
  ["cash", "Cash"],
  ["transfer", "Transfer"],
  ["card", "POS / Card"],
  ["credit", "On credit"],
  ["refunds", "Refunds"],
  ["paidOut", "Paid out"],
] as const;

const GRID = "lg:grid-cols-[1.5fr_0.6fr_repeat(7,minmax(0,1fr))_auto]";

export function dayLabel(day: string) {
  return formatDateSafe(parseLocalDateOnly(day), "EEE dd/MM/yyyy", day);
}

export function DayCloseRows({ days, today, currencyCode, onOpen }: DayCloseRowsProps) {
  const money = (value: number) => (value ? formatReportMoney(value, currencyCode) : "—");
  const total = (key: (typeof MONEY_COLUMNS)[number][0]) => days.reduce((sum, d) => sum + d[key], 0);
  const transactions = days.reduce((sum, d) => sum + d.transactions, 0);
  return (
    <div className="lg:border lg:border-slate-200 lg:dark:border-slate-800 lg:rounded-xl overflow-hidden">
      <div
        aria-hidden
        className={`hidden lg:grid ${GRID} gap-3 bg-muted/40 px-4 py-2 text-[11px] font-semibold uppercase text-muted-foreground whitespace-nowrap`}
      >
        <span>Day</span>
        <span className="text-right">Sales</span>
        {MONEY_COLUMNS.map(([key, label]) => (
          <span key={key} className="text-right">{label}</span>
        ))}
        <span className="w-14" />
      </div>
      <ul className="space-y-2 lg:space-y-0 lg:divide-y lg:divide-slate-200 lg:dark:divide-slate-800">
        {days.map((day) => {
          const quiet = day.transactions === 0;
          return (
            <li key={day.day}>
              <button
                type="button"
                onClick={() => onOpen(day.day)}
                aria-label={`View ${formatDateSafe(parseLocalDateOnly(day.day), "EEEE dd/MM/yyyy")}`}
                className={cn(
                  `w-full text-left grid grid-cols-2 ${GRID} gap-x-3 gap-y-1 items-center rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 text-[13px] hover:bg-muted/40 transition-colors lg:rounded-none lg:border-0 lg:bg-transparent lg:dark:bg-transparent`,
                  quiet && "text-muted-foreground",
                )}
              >
                <span className="font-medium">
                  {dayLabel(day.day)}
                  {day.day === today && <span className="block text-[11.5px] font-normal text-muted-foreground">Today · still selling</span>}
                </span>
                <span className="text-right tabular-nums lg:hidden">{quiet ? "No sales" : money(day.totalSales)}</span>
                <span className="hidden lg:block text-right tabular-nums">{day.transactions}</span>
                {MONEY_COLUMNS.map(([key]) => (
                  <span key={key} className={cn("hidden lg:block text-right tabular-nums", key === "totalSales" && "font-semibold", key === "credit" && day.credit > 0 && "text-amber-700 dark:text-amber-400")}>
                    {key === "totalSales" && quiet ? "No sales" : money(day[key])}
                  </span>
                ))}
                <span className="col-span-2 text-[12px] text-muted-foreground lg:hidden">
                  {quiet
                    ? day.refunds || day.paidOut ? `Refunds ${money(day.refunds)} · paid out ${money(day.paidOut)}` : "Nothing sold"
                    : `${day.transactions} sale${day.transactions === 1 ? "" : "s"} · cash ${money(day.cash)}${day.refunds ? ` · refunds ${money(day.refunds)}` : ""}${day.paidOut ? ` · paid out ${money(day.paidOut)}` : ""}`}
                </span>
                <ChevronRight className="hidden lg:block h-4 w-4 text-muted-foreground justify-self-end" />
              </button>
            </li>
          );
        })}
      </ul>
      <div className={`hidden lg:grid ${GRID} gap-3 border-t border-slate-200 dark:border-slate-800 bg-muted/40 px-4 py-2.5 text-[13px] font-semibold`}>
        <span>Total</span>
        <span className="text-right tabular-nums">{transactions}</span>
        {MONEY_COLUMNS.map(([key]) => (
          <span key={key} className="text-right tabular-nums">{formatReportMoney(total(key), currencyCode)}</span>
        ))}
        <span className="w-14" />
      </div>
    </div>
  );
}

export function dayTotals(days: DayCloseSummary[]) {
  return {
    activeDays: days.filter((d) => d.transactions > 0).length,
    sales: days.reduce((sum, d) => sum + d.totalSales, 0),
    cash: days.reduce((sum, d) => sum + d.cash, 0),
    paidOut: days.reduce((sum, d) => sum + d.paidOut, 0),
  };
}
