import type { ReportId } from "@/lib/hooks/use-report-export";

export interface ReportCatalogEntry {
  id: ReportId;
  title: string;
  description: string;
  emptyHint: string;
}

export interface ReportCatalogGroup {
  area: string;
  reports: ReportCatalogEntry[];
}

export interface ReportCatalogAccess {
  canViewFinancialReports: boolean;
  canViewCost: boolean;
}

export function getReportCatalog({ canViewFinancialReports, canViewCost }: ReportCatalogAccess): ReportCatalogGroup[] {
  const finance: ReportCatalogEntry[] = [
    {
      id: "expenses",
      title: "Expenses by category",
      description: "Every expense in the period with its category, vendor and how it was paid.",
      emptyHint: "No expenses were recorded in this period. Log one under Expenses, or pick a longer period.",
    },
  ];
  if (canViewFinancialReports) {
    finance.unshift({
      id: "profit-loss",
      title: "Profit & loss",
      description: "Revenue, cost of goods, expenses and profit for each month in the period.",
      emptyHint: "No sales, refunds or expenses in this period. Pick a longer period.",
    });
  }
  return [
    {
      area: "Sales",
      reports: [
        {
          id: "sales",
          title: "Detailed sales",
          description: "Every sale in the period: who sold it, how it was paid and what was refunded.",
          emptyHint: "No sales match this period and these filters. Try a longer period, All staff or All methods, and check this device has synced.",
        },
        {
          id: "top_sellers",
          title: "Top sellers",
          description: "Products ranked by revenue in the period.",
          emptyHint: "Nothing was sold in this period. Try a longer period or clear the staff and method filters.",
        },
      ],
    },
    {
      area: "Inventory",
      reports: [
        {
          id: "stock_batches",
          title: canViewCost ? "Inventory valuation" : "Stock levels",
          description: canViewCost
            ? "Stock on hand right now, what it cost and what it would sell for."
            : "Stock on hand right now and what it would sell for.",
          emptyHint: "No stock is recorded yet. Add products and receive stock under Inventory.",
        },
      ],
    },
    {
      area: "Customers",
      reports: [
        {
          id: "customers",
          title: "Loyalty & balances",
          description: "Each customer's points, what they owe you and what they've spent.",
          emptyHint: "No customers yet. Add one under Customers or at checkout.",
        },
      ],
    },
    { area: "Finance", reports: finance },
  ];
}

export function findReportEntry(groups: ReportCatalogGroup[], id: string | null): ReportCatalogEntry | undefined {
  if (!id) return undefined;
  for (const group of groups) {
    const match = group.reports.find((report) => report.id === id);
    if (match) return match;
  }
  return undefined;
}
