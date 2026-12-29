import type { DidYouKnowTipDefinition } from "./did-you-know-tips";

export const SETTINGS_TIPS: readonly DidYouKnowTipDefinition[] = [
  {
    id: "settings-scopes",
    title: "Settings is grouped by who a change affects",
    description:
      "Account settings apply to every branch, This branch settings to the branch picked at the top of that group, and This device settings only to the device in your hand.",
    permission: "manage_store_settings",
    href: "/settings/business-info",
    actionLabel: "Open Settings",
  },
  {
    id: "undo-restore",
    title: "Changed your mind after restoring a backup?",
    description:
      "In the browser app, Settings > Data & sync offers Undo restore until you close DumosRx. Restoring replaces everything on the device, so sync first.",
    permission: "backup_restore_data",
    href: "/settings/data-sync",
    actionLabel: "Open Data & sync",
  },
  {
    id: "sync-activity",
    title: "See what's sending and what needs you",
    description:
      "Settings > Data & sync says in one sentence whether your data is in the cloud. Needs you shows anything the cloud refused, with a fix or Send to support; On the way shows what sends by itself. It works offline.",
    permission: "backup_restore_data",
    href: "/settings/data-sync",
    actionLabel: "Open Data & sync",
  },
  {
    id: "change-business-type",
    title: "Switch a branch's business type safely",
    description:
      "Settings > Business info > Business type shows exactly what a switch changes for this branch before you confirm. Nothing is deleted: products, sales, customers and reports stay.",
    permission: "manage_store_settings",
    href: "/settings/business-info",
    actionLabel: "Business type",
  },
  {
    id: "delegate-billing",
    title: "Let someone else handle billing",
    description:
      "Billing is yours by default. Turn on Manage billing for a role in Settings > Roles and that person can renew your plan and see invoices. The Danger zone stays yours.",
    permission: "manage_roles_permissions",
    href: "/settings/roles",
    actionLabel: "Open Roles",
  },
  {
    id: "billing-history-rebates",
    title: "See every payment, with any rebate you were given",
    description:
      "Settings > Billing > Billing history lists each payment. When support records a bank-transfer payment with a discount or rebate, it shows under the amount you paid, with the reason.",
    permission: "manage_billing",
    href: "/settings/billing",
    actionLabel: "Open Billing",
  },
  {
    id: "hold-sale-on-branch-switch",
    title: "Switching branch mid-sale? Hold it first",
    description:
      "If checkout has items when you switch branch, DumosRx offers to hold the sale. It waits under Held sales at the branch you left.",
    permission: "hold_sales",
    href: "/pos",
    actionLabel: "Open checkout",
    gate: { key: "canManageMultiStore", planLabel: "Enterprise" },
  },
  {
    id: "time-format-preference",
    title: "Prefer 24-hour time, or a calmer clock?",
    description:
      "Settings > Appearance > Time switches this device between 12-hour (01:43 PM) and 24-hour (13:43) times, and can hide the seconds on the header clock.",
    permission: [],
    href: "/settings/appearance",
    actionLabel: "Open Appearance",
  },
  {
    id: "notification-chime",
    title: "One switch for every notification chime",
    description:
      "Settings > Appearance > Notifications sets whether this device chimes for new online orders and new notifications in the bell. Turn it off for a quiet till; popups and badges still show.",
    permission: [],
    href: "/settings/appearance",
    actionLabel: "Open Appearance",
  },
  {
    id: "sync-pill-touch-details",
    title: "Read the sync details on an iPad",
    description:
      "Tap the i next to the sync pill at the bottom of the sidebar, or press and hold the pill, to keep its details open. Tap outside or tap i again to close them; a quick tap on the pill still syncs.",
    permission: [],
  },
  {
    id: "devices-per-branch",
    title: "See every device and the branch it works as",
    description:
      "Settings > Security lists each signed-in device with its branch and last activity. Rename one so your team recognises it, or sign it out if it goes missing.",
    permission: "process_sales",
    href: "/settings/security",
    actionLabel: "Open Security",
  },
  {
    id: "staff-activity-feed",
    title: "See what happened today, by person",
    description:
      "Settings > Staff > Activity log groups sales, stock, settings and sign-ins by day. Filter by person or action type and load more as you scroll back.",
    permission: "view_activity_log",
    href: "/settings/staff",
    actionLabel: "Open Activity log",
  },
  {
    id: "owner-forgot-pin",
    title: "Forgot your PIN? Reset it yourself",
    description:
      "On the lock screen, tap Forgot PIN? and sign in with your DumosRx email and password to set a new PIN. It needs internet; your other devices pick it up after their next sync.",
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
