import { PAID_BY_METHOD_COLUMN, type ReportId } from "@/lib/hooks/use-report-export";

export interface ReportSummaryItem {
  label: string;
  value: number | null;
  format: "money" | "count";
}

type Row = Record<string, unknown>;

function sumColumn(rows: Row[], column: string): number | null {
  let total = 0;
  for (const row of rows) {
    const raw = row[column];
    if (raw == null || raw === "") continue;
    const value = typeof raw === "number" ? raw : Number(raw);
    if (!Number.isFinite(value)) return null;
    total += value;
  }
  return total;
}

function toNumber(raw: unknown): number {
  const value = typeof raw === "number" ? raw : Number(raw);
  return Number.isFinite(value) ? value : 0;
}

function paidPart(row: Row): number {
  return PAID_BY_METHOD_COLUMN in row ? toNumber(row[PAID_BY_METHOD_COLUMN]) : toNumber(row.Total);
}

const money = (label: string, value: number | null): ReportSummaryItem => ({ label, value, format: "money" });
const count = (label: string, value: number | null): ReportSummaryItem => ({ label, value, format: "count" });

export function getReportSummary(reportId: ReportId, rows: Row[]): ReportSummaryItem[] {
  switch (reportId) {
    case "sales": {
      const gross = rows.reduce((sum, row) => sum + paidPart(row), 0);
      const refunded = rows.reduce((sum, row) => {
        const total = toNumber(row.Total);
        const refund = toNumber(row.Refunded);
        return sum + (total > 0 ? (refund * paidPart(row)) / total : refund);
      }, 0);
      return [
        money("Gross sales", gross),
        count("Transactions", rows.length),
        money("Average sale", rows.length > 0 ? gross / rows.length : 0),
        money("Refunded", refunded),
      ];
    }
    case "top_sellers":
      return [
        money("Revenue", sumColumn(rows, "Revenue")),
        count("Units sold", sumColumn(rows, "Qty Sold")),
        count("Products", rows.length),
      ];
    case "stock_batches": {
      const items = [count("Products", rows.length), count("Units in stock", sumColumn(rows, "Stock Qty"))];
      const hasCost = rows.some((row) => "Stock Value" in row);
      return hasCost ? [...items, money("Stock value", sumColumn(rows, "Stock Value"))] : items;
    }
    case "customers":
      return [
        count("Customers", rows.length),
        money("Owed to you", sumColumn(rows, "Outstanding Balance")),
        count("Loyalty points", sumColumn(rows, "Loyalty Points")),
      ];
    case "expenses":
      return [money("Total spent", sumColumn(rows, "Amount")), count("Expenses", rows.length)];
    case "profit-loss":
      return [
        money("Revenue", sumColumn(rows, "Revenue")),
        money("Expenses", sumColumn(rows, "Expenses")),
        money("Net profit", sumColumn(rows, "Net Profit")),
      ];
  }
}
