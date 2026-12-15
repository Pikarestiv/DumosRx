import type { ReportId } from "@/lib/hooks/use-report-export";

export interface ReportCatalogEntry {
  id: ReportId;
  title: string;
  description: string;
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
    },
  ];
  if (canViewFinancialReports) {
    finance.unshift({
      id: "profit-loss",
      title: "Profit & loss",
      description: "Revenue, cost of goods, expenses and profit for each month in the period.",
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
        },
        {
          id: "top_sellers",
          title: "Top sellers",
          description: "Products ranked by revenue in the period.",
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
