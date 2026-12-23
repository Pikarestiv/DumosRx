import { PERMISSION_CATALOG } from "./permissions";

// Every settings tab that was hidden behind the coarse `isAdmin` check (i.e.
// Rationale: docs/CLIENT_LIB_COMMENTS.md#constants-settings-tabs-ts-L3
export const ADMIN_ONLY_SETTINGS_TABS = [
  "my-profile",
  "business-info",
  "branches",
  "payment-methods",
  "receipts",
  "checkout",
  "online-store",
  "units",
  "categories",
  "data-sync",
  "staff",
  "app-updates",
  "billing",
  "roles",
  "danger-zone",
] as const;

export const DIAGNOSTICS_SETTINGS_TAB = "diagnostics";

export const SETTINGS_FALLBACK_TAB = "appearance";

export const settingsTabRoute = (tab: string) => `/settings/${tab}`;

export const DATA_SYNC_ROUTE = settingsTabRoute("data-sync");

export const ACCOUNT_MANAGER_ROUTE = "/settings/help-support#contact-specialist";

export const ALL_SETTINGS_TABS = [
  "my-profile",
  "security",
  "branches",
  "staff",
  "roles",
  "billing",
  "business-info",
  "checkout",
  "payment-methods",
  "receipts",
  "online-store",
  "stock-alerts",
  "units",
  "categories",
  "appearance",
  "data-sync",
  "app-updates",
  "help-support",
  "danger-zone",
  DIAGNOSTICS_SETTINGS_TAB,
] as const;

export const SETTINGS_TAB_ALIASES: ReadonlyMap<string, string> = new Map([
  ["account", "my-profile"],
  ["personal-info", "my-profile"],
  ["store", "business-info"],
  ["general", "appearance"],
  ["alerts", "stock-alerts"],
  ["notifications", "stock-alerts"],
  ["register-configs", "checkout"],
  ["product-units", "units"],
  ["receipt-settings", "receipts"],
  ["data", "data-sync"],
  ["cloud", "data-sync"],
  ["system", "app-updates"],
]);

export function resolveSettingsTabAlias(tab: string): string {
  return SETTINGS_TAB_ALIASES.get(tab) ?? tab;
}

// The Store & Settings permission key each settings tab requires, replacing the one coarse `isAdmin` gate that used to cover all of them.
// Rationale: docs/CLIENT_LIB_COMMENTS.md#constants-settings-tabs-L49
export const SETTINGS_TAB_PERMISSIONS: Record<string, string> = {
  "business-info": "manage_store_settings",
  branches: "manage_store_settings",
  receipts: "manage_store_settings",
  checkout: "manage_store_settings",
  "payment-methods": "manage_payment_accounts",
  "online-store": "manage_online_store",
  "data-sync": "backup_restore_data",
  "app-updates": "manage_device_settings",
  billing: "manage_billing",
};

// The two support sessions that can see the diagnostics console.
// Rationale: docs/CLIENT_LIB_COMMENTS.md#constants-settings-tabs-ts-L67
export interface SettingsTabAccessContext {
  inspecting?: boolean;
  impersonating?: boolean;
}

export const isAccountOwnerRole = (role: string | null | undefined) =>
  role === "store_owner" || role === "super_admin";

// Pure so the whole tab-visibility rule is unit-testable without an auth render harness.
// Rationale: docs/CLIENT_LIB_COMMENTS.md#constants-settings-tabs-ts-L62
export function canAccessSettingsTab(
  tab: string,
  isAdmin: boolean,
  hasKey: (key: string) => boolean,
  context: SettingsTabAccessContext = {},
): boolean {
  // Both support sessions, not just inspection:
  // Rationale: docs/CLIENT_LIB_COMMENTS.md#line-constants-settings-tabs-ts-L73
  if (tab === DIAGNOSTICS_SETTINGS_TAB) {
    return !!context.inspecting || !!context.impersonating;
  }

  // An on-till inspection is read-only, so it is denied the tabs whose actions bypass the write guard.
  // Rationale: docs/CLIENT_LIB_COMMENTS.md#line-constants-settings-tabs-ts-L80
  if (context.inspecting) return false;

  const required = SETTINGS_TAB_PERMISSIONS[tab];
  if (required) return hasKey(required);
  return isAdmin || !(ADMIN_ONLY_SETTINGS_TABS as readonly string[]).includes(tab);
}

/** Guards against a typo in the map above silently granting a tab to
 * everyone: an unknown key would never be in any group's permission list. */
export function settingsTabPermissionKeysAreInCatalog(): boolean {
  const known = new Set(PERMISSION_CATALOG.map((p) => p.key));
  return Object.values(SETTINGS_TAB_PERMISSIONS).every((k) => known.has(k));
}
