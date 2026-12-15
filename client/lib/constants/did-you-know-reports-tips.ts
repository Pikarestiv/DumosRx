import type { DidYouKnowTipDefinition } from "./did-you-know-tips";

export const REPORTS_TIPS: readonly DidYouKnowTipDefinition[] = [
  {
    id: "daily-close-reconcile",
    title: "Reconcile your cash drawer with Daily Close",
    description:
      "Review Net Cash Expected (after cash refunds, cash expenses, and drawer spot sourcing) plus payment account totals in one view.",
    permission: "run_daily_close",
    href: "/reports?tab=daily_close",
    actionLabel: "Open Daily Close",
  },
  {
    id: "reports-filters-per-report",
    title: "Each report keeps its own filters",
    description:
      "Pick a report from the grouped list to see its totals on screen. Sales reports filter by period, staff and payment method; stock and customer reports show what's on hand now.",
    permission: "view_reports",
    href: "/reports?tab=reports",
    actionLabel: "Open Reports",
    gate: { key: "canUseAdvancedReports", planLabel: "Pro & Enterprise" },
  },
];
