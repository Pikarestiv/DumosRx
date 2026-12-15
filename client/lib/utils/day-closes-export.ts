import { formatDateSafe, parseLocalDateOnly } from "@/lib/utils/date-utils";
import { formatReportMoney } from "@/lib/utils/report-cell-format";
import type { DayCloseSummary } from "@/lib/db/queries/day-close-summaries";

export const DAY_CLOSES_HEADERS = ["Day", "Sales", "Total", "Cash", "Transfer", "POS / Card", "On credit", "Refunds", "Paid out"];

type Cell = string | number;

function escapeCsv(value: Cell) {
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function dayClosesRows(days: DayCloseSummary[], money: (value: number) => Cell): Record<string, Cell>[] {
  return days.map((d) => ({
    Day: formatDateSafe(parseLocalDateOnly(d.day), "EEE dd/MM/yyyy", d.day),
    Sales: d.transactions,
    Total: money(d.totalSales),
    Cash: money(d.cash),
    Transfer: money(d.transfer),
    "POS / Card": money(d.card),
    "On credit": money(d.credit),
    Refunds: money(d.refunds),
    "Paid out": money(d.paidOut),
  }));
}

export function dayClosesCsv(days: DayCloseSummary[]): string {
  const rows = dayClosesRows(days, (value) => value);
  return [DAY_CLOSES_HEADERS, ...rows.map((row) => DAY_CLOSES_HEADERS.map((h) => row[h]))]
    .map((line) => line.map(escapeCsv).join(","))
    .join("\n");
}

export function dayClosesPdfRows(days: DayCloseSummary[], currencyCode?: string) {
  return dayClosesRows(days, (value) => formatReportMoney(value, currencyCode));
}
