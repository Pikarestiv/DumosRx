import type { ReportId } from "@/lib/constants/report-config";
import { NEAR_EXPIRY_WINDOW_DAYS } from "@/lib/db/queries/reports-extended";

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
  showPrescriptions?: boolean;
}

export function getReportCatalog({ canViewFinancialReports, canViewCost, showPrescriptions = false }: ReportCatalogAccess): ReportCatalogGroup[] {
  const finance: ReportCatalogEntry[] = [
    {
      id: "expenses",
      title: "Expenses by category",
      description: "Every expense in the period with its category, vendor and how it was paid.",
      emptyHint: "No expenses were recorded in this period. Log one under Expenses, or pick a longer period.",
    },
    {
      id: "vat",
      title: "VAT summary",
      description: "VAT charged on sales each month, less the VAT share of refunds.",
      emptyHint: "No VAT was charged in this period. If you charge VAT, set the rate under Settings > Business info.",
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
        {
          id: "returns",
          title: "Returns & refunds",
          description: "Every return in the period: the sale, the items, the amount refunded and why.",
          emptyHint: "No returns in this period. Pick a longer period if you expected some.",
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
        {
          id: "near_expiry",
          title: "Near-expiry & expired",
          description: `Batches with stock that have expired or expire in the next ${NEAR_EXPIRY_WINDOW_DAYS} days, soonest first.`,
          emptyHint: `Nothing in stock expires in the next ${NEAR_EXPIRY_WINDOW_DAYS} days. Batches without an expiry date aren't listed.`,
        },
        {
          id: "low_stock",
          title: "Low stock & reorder",
          description: "Products that are out of stock or at or below their reorder level, with how many you're short. Expired stock doesn't count.",
          emptyHint: "Nothing is out of stock or at its reorder level. Products you don't track stock for aren't checked.",
        },
        {
          id: "stock_adjustments",
          title: "Stock adjustments",
          description: "Manual stock corrections and stock counts in the period, who made them and why.",
          emptyHint: "No adjustments or stock counts in this period. Pick a longer period if you expected some.",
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
    ...(showPrescriptions
      ? [
          {
            area: "Compliance",
            reports: [
              {
                id: "prescriptions_dispensed" as const,
                title: "Prescriptions dispensed",
                description: "Prescriptions marked dispensed in the period, with patient, doctor and items.",
                emptyHint: "No prescriptions were dispensed in this period.",
              },
            ],
          },
        ]
      : []),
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
