import type { DidYouKnowTipDefinition } from "./did-you-know-tips";

export const REPORTS_TIPS: readonly DidYouKnowTipDefinition[] = [
  {
    id: "daily-close-reconcile",
    title: "Reconcile your cash drawer with Daily Close",
    description:
      "Daily Close opens on today: tap any number to see what's behind it, step back a day with the arrows, or open All days to scan the whole period.",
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
  {
    id: "analytics-how-customers-paid",
    title: "See how customers paid, split sales included",
    description:
      "Analytics shows sales by cash, POS, transfer and credit for any period. A split sale counts under each method it used, and filtering a report by Cash counts only the cash part. Every Analytics tab has its own Print / Export menu, and branch owners get a Branches tab.",
    permission: "view_reports",
    href: "/reports?tab=analytics",
    actionLabel: "Open Analytics",
    gate: { key: "canUseAdvancedReports", planLabel: "Pro & Enterprise" },
  },
  {
    id: "my-day-staff-close",
    title: "See your own day and send it to the owner",
    description:
      "My day shows only your sales, what you took by cash, transfer, POS and credit, and the cash to hand in. Send it to the owner on WhatsApp in one tap.",
    permission: "run_daily_close",
    href: "/my-day",
    actionLabel: "Open My day",
  },
];
