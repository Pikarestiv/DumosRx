import type { DidYouKnowTipDefinition } from "./did-you-know-tips";

export const REPORTS_TIPS: readonly DidYouKnowTipDefinition[] = [
  {
    id: "daily-close-reconcile",
    title: "Reconcile your cash drawer with Daily close",
    description:
      "Daily close shows today's sales, the refunds beside them and sales after refunds. Tap a number to see what's behind it.",
    permission: "view_reports",
    href: "/reports?tab=daily_close",
    actionLabel: "Open Daily close",
  },
  {
    id: "reports-filters-per-report",
    title: "Each report keeps its own filters",
    description:
      "Sales reports filter by period, staff and payment method. Stock and customer reports show what's on hand now.",
    permission: "view_reports",
    href: "/reports?tab=reports",
    actionLabel: "Open Reports",
    gate: { key: "canUseAdvancedReports", planLabel: "Pro & Enterprise" },
  },
  {
    id: "analytics-how-customers-paid",
    title: "See how customers paid, split sales included",
    description:
      "Analytics splits sales by cash, POS, transfer and credit. A split sale counts under each method it used.",
    permission: "view_reports",
    href: "/reports?tab=analytics",
    actionLabel: "Open Analytics",
    gate: { key: "canUseAdvancedReports", planLabel: "Pro & Enterprise" },
  },
  {
    id: "max-stock-reorder-list",
    title: "Set a maximum stock and get an order list",
    description:
      "Give a product a Maximum stock. Over-stock shows in Needs attention, and Low stock & reorder suggests how many to order.",
    permission: ["manage_products", "view_reports"],
    href: "/reports?tab=reports&report=low_stock",
    actionLabel: "Open reorder list",
    gate: { key: "canUseAdvancedReports", planLabel: "Pro & Enterprise" },
  },
  {
    id: "my-day-staff-close",
    title: "See your own day and send it to the owner",
    description:
      "My day shows your own sales, how they were paid and the cash to hand in. Send it to the owner on WhatsApp in one tap.",
    permission: "process_sales",
    href: "/my-day",
    actionLabel: "Open My day",
  },
];
