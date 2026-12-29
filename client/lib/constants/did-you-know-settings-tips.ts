import type { DidYouKnowTipDefinition } from "./did-you-know-tips";

export const SETTINGS_TIPS: readonly DidYouKnowTipDefinition[] = [
  {
    id: "settings-scopes",
    title: "Settings is grouped by who a change affects",
    description:
      "Account settings apply to every branch, This branch to the branch picked above, and This device only to this device.",
    permission: "manage_store_settings",
    href: "/settings/business-info",
    actionLabel: "Open Settings",
  },
  {
    id: "undo-restore",
    title: "Changed your mind after restoring a backup?",
    description:
      "In the browser app, Settings > Data & sync offers Undo restore until you close DumosRx. Sync before you restore.",
    permission: "backup_restore_data",
    href: "/settings/data-sync",
    actionLabel: "Open Data & sync",
  },
  {
    id: "sync-activity",
    title: "See what's sending and what needs you",
    description:
      "Settings > Data & sync says whether your data is in the cloud and shows anything the cloud refused, with a fix.",
    permission: "backup_restore_data",
    href: "/settings/data-sync",
    actionLabel: "Open Data & sync",
  },
  {
    id: "change-business-type",
    title: "Switch a branch's business type safely",
    description:
      "Settings > Business info > Business type shows what a switch changes before you confirm. Nothing is deleted.",
    permission: "manage_store_settings",
    href: "/settings/business-info",
    actionLabel: "Business type",
  },
  {
    id: "delegate-billing",
    title: "Let someone else handle billing",
    description:
      "Turn on Manage billing for a role in Settings > Roles so that person can renew your plan and see invoices.",
    permission: "manage_roles_permissions",
    href: "/settings/roles",
    actionLabel: "Open Roles",
  },
  {
    id: "billing-history-rebates",
    title: "See every payment, with any rebate you were given",
    description:
      "Settings > Billing > Billing history lists each payment, with any discount or rebate support recorded and why.",
    permission: "manage_billing",
    href: "/settings/billing",
    actionLabel: "Open Billing",
  },
  {
    id: "hold-sale-on-branch-switch",
    title: "Switching branch mid-sale? Hold it first",
    description:
      "Switch branch with items in checkout and DumosRx offers to hold the sale at the branch you left.",
    permission: "hold_sales",
    href: "/pos",
    actionLabel: "Open checkout",
    gate: { key: "canManageMultiStore", planLabel: "Enterprise" },
  },
  {
    id: "time-format-preference",
    title: "Prefer 24-hour time, or a calmer clock?",
    description:
      "Settings > Appearance > Time switches this device between 01:43 PM and 13:43, and can hide the clock's seconds.",
    permission: [],
    href: "/settings/appearance",
    actionLabel: "Open Appearance",
  },
  {
    id: "notification-chime",
    title: "One switch for every notification chime",
    description:
      "Settings > Appearance > Notifications turns this device's chime for online orders and the bell on or off.",
    permission: [],
    href: "/settings/appearance",
    actionLabel: "Open Appearance",
  },
  {
    id: "sync-pill-touch-details",
    title: "Read the sync details on an iPad",
    description:
      "Tap the i next to the sync pill, or press and hold the pill, to keep its details open. A quick tap still syncs.",
    permission: [],
  },
  {
    id: "devices-per-branch",
    title: "See every device and the branch it works as",
    description:
      "Settings > Security lists each signed-in device with its branch and last activity. Rename it, or sign it out.",
    permission: "process_sales",
    href: "/settings/security",
    actionLabel: "Open Security",
  },
  {
    id: "staff-activity-feed",
    title: "See what happened today, by person",
    description:
      "Settings > Staff > Activity log groups sales, stock, settings and sign-ins by day. Filter by person or action.",
    permission: "view_activity_log",
    href: "/settings/staff",
    actionLabel: "Open Activity log",
  },
  {
    id: "owner-forgot-pin",
    title: "Forgot your PIN? Reset it yourself",
    description:
      "On the lock screen, tap Forgot PIN? and sign in with your email and password to set a new one. Needs internet.",
    permission: "manage_billing",
  },
  {
    id: "help-and-support",
    title: "Help is one tap away for everyone",
    description:
      "Settings > Help & support has the guides, the assistant and your account manager's contact, whatever your role.",
    permission: "process_sales",
    href: "/settings/help-support",
    actionLabel: "Open Help & support",
  },
];
