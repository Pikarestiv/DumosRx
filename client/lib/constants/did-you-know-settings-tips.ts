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
    id: "change-business-type",
    title: "Switch a branch's business type safely",
    description:
      "Settings > Business info > Business type shows exactly what a switch changes for this branch before you confirm. Nothing is deleted: products, sales, customers and reports stay.",
    permission: "manage_store_settings",
    href: "/settings/business-info",
    actionLabel: "Business type",
  },
];
