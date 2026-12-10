import {
  AlertTriangle,
  Bell,
  Building2,
  CreditCard,
  Database,
  Globe,
  KeyRound,
  LifeBuoy,
  Palette,
  Receipt,
  Ruler,
  Shield,
  SlidersHorizontal,
  Smartphone,
  Stethoscope,
  Store,
  Tags,
  UserRound,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";

export interface SettingsNavItem {
  value: string;
  label: string;
  description: string;
  icon: LucideIcon;
}

export type SettingsNavGroupId = "account" | "branch" | "device" | "support" | "danger";

export interface SettingsNavGroup {
  id: SettingsNavGroupId;
  label?: string;
  items: SettingsNavItem[];
}

export const SETTINGS_NAV_GROUPS: SettingsNavGroup[] = [
  {
    id: "account",
    label: "Account",
    items: [
      { value: "my-profile", label: "My profile", description: "Name, username and phone", icon: UserRound },
      { value: "security", label: "Security", description: "PIN, auto-lock and signed-in devices", icon: Shield },
      { value: "branches", label: "Branches", description: "Your shops and where they are", icon: Store },
      { value: "staff", label: "Staff", description: "People who can sign in", icon: Users },
      { value: "roles", label: "Roles", description: "What each role can do", icon: KeyRound },
      { value: "billing", label: "Billing", description: "Plan, invoices and referrals", icon: CreditCard },
    ],
  },
  {
    id: "branch",
    label: "This branch",
    items: [
      { value: "business-info", label: "Business info", description: "Name, contact, tax and business type", icon: Building2 },
      { value: "checkout", label: "Checkout", description: "Rules for selling", icon: SlidersHorizontal },
      { value: "payment-methods", label: "Payment methods", description: "Cash, card, transfer and accounts", icon: Wallet },
      { value: "receipts", label: "Receipts", description: "What prints on your receipts", icon: Receipt },
      { value: "online-store", label: "Online store", description: "Storefront and online payments", icon: Globe },
      { value: "stock-alerts", label: "Stock alerts", description: "Low stock and expiry warnings", icon: Bell },
      { value: "units", label: "Units", description: "Selling and pack units", icon: Ruler },
      { value: "categories", label: "Categories", description: "Product and service groups", icon: Tags },
    ],
  },
  {
    id: "device",
    label: "This device",
    items: [
      { value: "appearance", label: "Appearance", description: "Theme and colours", icon: Palette },
      { value: "data-sync", label: "Data & sync", description: "Sync, backups and troubleshooting", icon: Database },
      { value: "app-updates", label: "App & updates", description: "Version, updates and install", icon: Smartphone },
    ],
  },
  {
    id: "support",
    items: [
      { value: "help-support", label: "Help & support", description: "Guides and your account manager", icon: LifeBuoy },
      { value: "diagnostics", label: "Diagnostics", description: "What this device believes about its own sync", icon: Stethoscope },
    ],
  },
  {
    id: "danger",
    items: [
      { value: "danger-zone", label: "Danger zone", description: "Resets and deletions", icon: AlertTriangle },
    ],
  },
];

export const SETTINGS_NAV_TAB_VALUES = SETTINGS_NAV_GROUPS.flatMap((group) => group.items.map((item) => item.value));

export function settingsTabLabel(tab: string): string {
  for (const group of SETTINGS_NAV_GROUPS) {
    const item = group.items.find((entry) => entry.value === tab);
    if (item) return item.label;
  }
  return tab;
}

export function settingsTabGroup(tab: string): SettingsNavGroupId | undefined {
  return SETTINGS_NAV_GROUPS.find((group) => group.items.some((item) => item.value === tab))?.id;
}
