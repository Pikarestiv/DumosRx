import { formatDateSafe, parseLocalDateOnly } from "@/lib/utils/date-utils";
import { formatReportMoney } from "@/lib/utils/report-cell-format";
import { rowsToCsv, type ExportCell } from "@/lib/utils/table-export";
import type { DayCloseSummary } from "@/lib/db/queries/day-close-summaries";

export const DAY_CLOSES_HEADERS = ["Day", "Sales", "Total", "Cash", "Transfer", "POS / Card", "On credit", "Refunds", "Paid out"];

export function dayClosesRows(days: DayCloseSummary[], money: (value: number) => ExportCell): Record<string, ExportCell>[] {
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
  return rowsToCsv(DAY_CLOSES_HEADERS, dayClosesRows(days, (value) => value));
}

export function dayClosesPdfRows(days: DayCloseSummary[], currencyCode?: string) {
  return dayClosesRows(days, (value) => formatReportMoney(value, currencyCode));
}
