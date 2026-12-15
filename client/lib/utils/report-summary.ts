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
    case "near_expiry": {
      const items = [
        count("Batches", rows.length),
        count("Expired", rows.filter((row) => toNumber(row["Days Left"]) < 0).length),
        count("Units", sumColumn(rows, "Qty")),
      ];
      const hasCost = rows.some((row) => "Cost Value" in row);
      return hasCost ? [...items, money("Value at cost", sumColumn(rows, "Cost Value"))] : items;
    }
    case "low_stock":
      return [
        count("Products", rows.length),
        count("Out of stock", rows.filter((row) => row.Status === "Out of stock").length),
        count("Units short", sumColumn(rows, "Short By")),
      ];
    case "stock_adjustments": {
      const changes = rows.map((row) => toNumber(row.Change));
      const items = [
        count("Adjustments", rows.length),
        count("Units removed", changes.filter((c) => c < 0).reduce((sum, c) => sum - c, 0)),
        count("Units added", changes.filter((c) => c > 0).reduce((sum, c) => sum + c, 0)),
      ];
      const hasCost = rows.some((row) => "Value" in row);
      return hasCost ? [...items, money("Net value", sumColumn(rows, "Value"))] : items;
    }
    case "returns":
      return [count("Returns", rows.length), money("Refunded", sumColumn(rows, "Refunded"))];
    case "vat":
      return [
        money("VAT collected", sumColumn(rows, "VAT Collected")),
        money("VAT refunded", sumColumn(rows, "VAT Refunded")),
        money("Net VAT", sumColumn(rows, "Net VAT")),
      ];
    case "prescriptions_dispensed":
      return [count("Prescriptions", rows.length), money("Total value", sumColumn(rows, "Total"))];
    case "profit-loss":
      return [
        money("Revenue", sumColumn(rows, "Revenue")),
        money("Expenses", sumColumn(rows, "Expenses")),
        money("Net profit", sumColumn(rows, "Net Profit")),
      ];
  }
}
