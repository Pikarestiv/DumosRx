import { formatMetricCurrency } from "@/lib/utils";

export interface ReportColumnLayout {
  moneyColumns: string[];
  totalColumns: string[];
  receiptColumn?: string;
}

const TXN_PREFIX = "TXN-";
const SHORT_RECEIPT_LENGTH = 8;

export function formatReportMoney(value: number, currencyCode?: string): string {
  return formatMetricCurrency(value, currencyCode);
}

export function shortReceiptNumber(reference: string): string {
  if (!reference.startsWith(TXN_PREFIX)) return reference;
  const body = reference.slice(TXN_PREFIX.length);
  if (/^\d+$/.test(body)) return `…${body.slice(-SHORT_RECEIPT_LENGTH)}`;
  return body.slice(0, SHORT_RECEIPT_LENGTH);
}

function toFiniteNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string" || value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function formatReportCell(column: string, value: unknown, layout: ReportColumnLayout, currencyCode?: string): string {
  if (value == null) return "";
  if (column === layout.receiptColumn && typeof value === "string") return shortReceiptNumber(value);
  if (layout.moneyColumns.includes(column)) {
    const amount = toFiniteNumber(value);
    return amount == null ? String(value) : formatReportMoney(amount, currencyCode);
  }
  return String(value);
}

export function reportTotals(rows: Record<string, unknown>[], layout: ReportColumnLayout, currencyCode?: string): Record<string, string> {
  if (rows.length === 0) return {};
  const totals: Record<string, string> = {};
  for (const column of layout.totalColumns) {
    let sum = 0;
    let unknown = false;
    for (const row of rows) {
      const raw = row[column];
      if (raw == null || raw === "") continue;
      const amount = toFiniteNumber(raw);
      if (amount == null) unknown = true;
      else sum += amount;
    }
    totals[column] = unknown
      ? "Unknown"
      : layout.moneyColumns.includes(column)
        ? formatReportMoney(sum, currencyCode)
        : String(Math.round(sum * 100) / 100);
  }
  return totals;
}
