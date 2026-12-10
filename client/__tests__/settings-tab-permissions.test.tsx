import { describe, it, expect, vi } from "vitest";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";

import {
  SETTINGS_TAB_PERMISSIONS,
  canAccessSettingsTab,
  resolveSettingsTabAlias,
  settingsTabPermissionKeysAreInCatalog,
} from "@/lib/constants/settings-tabs";
import { DEFAULT_GROUP_PERMISSIONS, ENFORCED_PERMISSION_KEYS } from "@/lib/constants/permissions";
import { hasPermission } from "@/lib/hooks/use-permissions";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) =>
    React.createElement("a", { href, ...rest }, children),
}));

// The Settings tabs were all behind one coarse isAdmin check.
// Rationale: docs/CLIENT_COMMENTS.md#block-__tests__-settings-tab-permissions-test-tsx-L17
describe("settings tab permission map", () => {
  it("maps each Store & Settings tab to its own key", () => {
    expect(SETTINGS_TAB_PERMISSIONS["business-info"]).toBe("manage_store_settings");
    expect(SETTINGS_TAB_PERMISSIONS["branches"]).toBe("manage_store_settings");
    expect(SETTINGS_TAB_PERMISSIONS["receipts"]).toBe("manage_store_settings");
    expect(SETTINGS_TAB_PERMISSIONS["checkout"]).toBe("manage_store_settings");
    expect(SETTINGS_TAB_PERMISSIONS["payment-methods"]).toBe("manage_payment_accounts");
    expect(SETTINGS_TAB_PERMISSIONS["online-store"]).toBe("manage_online_store");
    expect(SETTINGS_TAB_PERMISSIONS["data-sync"]).toBe("backup_restore_data");
    expect(SETTINGS_TAB_PERMISSIONS["app-updates"]).toBe("manage_device_settings");
  });

  it("leaves the tabs owned by other categories on the isAdmin fallback", () => {
    for (const tab of ["my-profile", "units", "categories", "staff", "roles", "danger-zone"]) {
      expect(SETTINGS_TAB_PERMISSIONS[tab]).toBeUndefined();
    }
  });

  it("only names keys that exist in the catalog", () => {
    expect(settingsTabPermissionKeysAreInCatalog()).toBe(true);
  });

  it("records every mapped key as enforced", () => {
    for (const key of Object.values(SETTINGS_TAB_PERMISSIONS)) {
      expect(ENFORCED_PERMISSION_KEYS.has(key)).toBe(true);
    }
  });

  it("resolves a mapped tab by its key alone, ignoring isAdmin", () => {
    expect(canAccessSettingsTab("checkout", true, () => false)).toBe(false);
    expect(canAccessSettingsTab("checkout", false, (k) => k === "manage_store_settings")).toBe(true);
  });

  it("opens Billing to whoever holds manage_billing, never to isAdmin alone", () => {
    expect(canAccessSettingsTab("billing", true, () => false)).toBe(false);
    expect(canAccessSettingsTab("billing", false, (k) => k === "manage_billing")).toBe(true);
  });

  it("opens Billing to the owner and not to a default Admin group", () => {
    const can = (role: string, group: { permissions: string[] } | null) =>
      canAccessSettingsTab("billing", true, (k) => hasPermission({ role }, group, k));
    expect(can("store_owner", null)).toBe(true);
    expect(can("admin", { permissions: DEFAULT_GROUP_PERMISSIONS.admin })).toBe(false);
    expect(can("admin", null)).toBe(false);
    expect(can("manager", { permissions: ["manage_billing"] })).toBe(true);
  });

  it("opens Help & support to every role but not to an on-device inspection", () => {
    expect(canAccessSettingsTab("help-support", false, () => false)).toBe(true);
    expect(canAccessSettingsTab("help-support", false, () => false, { inspecting: true })).toBe(false);
  });

  it("keeps the isAdmin fallback for unmapped tabs", () => {
    expect(canAccessSettingsTab("danger-zone", true, () => false)).toBe(true);
    expect(canAccessSettingsTab("danger-zone", false, () => true)).toBe(false);
    expect(canAccessSettingsTab("appearance", false, () => false)).toBe(true);
  });
});

async function renderNav(
  Component: React.ComponentType<{ isAdmin: boolean; canAccessTab?: (tab: string) => boolean }>,
  canAccessTab: (tab: string) => boolean,
): Promise<HTMLElement> {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root: Root = createRoot(container);
  await act(() => {
    root.render(React.createElement(Component, { isAdmin: true, canAccessTab }));
    return Promise.resolve();
  });
  return container;
}

const NAV_LABELS: Record<string, string> = {
  "business-info": "Business info",
  branches: "Branches",
  "payment-methods": "Payment methods",
  receipts: "Receipts",
  checkout: "Checkout",
  "online-store": "Online store",
  "data-sync": "Data & sync",
  billing: "Billing",
  "app-updates": "App & updates",
};

describe("settings navigation honours the per-tab keys", () => {
  it("hides every tab whose key is withheld from an otherwise-admin session (mobile list)", async () => {
    const { SettingsMobileMenu } = await import("@/components/settings/settings-mobile-menu");
    const container = await renderNav(SettingsMobileMenu, () => false);
    for (const [tab, label] of Object.entries(NAV_LABELS)) {
      expect(container.querySelector(`a[href="/settings/${tab}"]`), label).toBeNull();
    }
  });

  it("still shows them when the keys are held (mobile list)", async () => {
    const { SettingsMobileMenu } = await import("@/components/settings/settings-mobile-menu");
    const container = await renderNav(SettingsMobileMenu, () => true);
    for (const [tab, label] of Object.entries(NAV_LABELS)) {
      expect(container.querySelector(`a[href="/settings/${tab}"]`), label).not.toBeNull();
    }
  });

  it("drops only the Billing entry when only Billing is withheld", async () => {
    const { SettingsMobileMenu } = await import("@/components/settings/settings-mobile-menu");
    const container = await renderNav(SettingsMobileMenu, (tab) => tab !== "billing");
    expect(container.querySelector('a[href="/settings/billing"]')).toBeNull();
    expect(container.querySelector('a[href="/settings/data-sync"]')).not.toBeNull();
    expect(container.querySelector('a[href="/settings/business-info"]')).not.toBeNull();
  });
});

describe("old settings URLs", () => {
  it.each([
    ["personal-info", "my-profile"],
    ["account", "my-profile"],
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
  ])("sends /settings/%s to /settings/%s", (oldTab, newTab) => {
    expect(resolveSettingsTabAlias(oldTab)).toBe(newTab);
  });

  it("leaves current and unknown tabs alone", () => {
    expect(resolveSettingsTabAlias("receipts")).toBe("receipts");
    expect(resolveSettingsTabAlias("nope")).toBe("nope");
  });
});
