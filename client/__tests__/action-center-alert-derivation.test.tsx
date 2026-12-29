import { describe, it, expect, beforeEach, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import React from "react";

type LicenseStatus = {
  isValid: boolean;
  tier: string;
  isTrial: boolean;
  expiryDate?: string | null;
};

const state = {
  isAuthenticated: true,
  isAdmin: true,
  role: "store_owner",
  storeProfile: null as Record<string, unknown> | null,
  staffCount: 3,
  syncQueueCount: 0,
  license: null as LicenseStatus | null,
  showWidgetPrompt: false,
  isTauri: true,
  isStandalonePwa: false,
  payables: { overdueCount: 0, overdueTotal: 0, dueSoonCount: 0, dueSoonTotal: 0 },
};

vi.mock("@/lib/context/auth-context", () => ({
  useAuth: () => ({
    isAuthenticated: state.isAuthenticated,
    isAdmin: state.isAdmin,
    user: { role: state.role },
  }),
}));

vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({ storeProfile: state.storeProfile }),
}));

vi.mock("@/lib/db/queries/payables", () => ({
  getPayablesDueSummary: vi.fn(() => Promise.resolve(state.payables)),
}));

vi.mock("@/lib/db/queries/auth", () => ({
  getStaffCount: vi.fn(() => Promise.resolve(state.staffCount)),
}));

vi.mock("@/lib/db/queries/setup", () => ({
  getSyncQueueCount: vi.fn(() => Promise.resolve(state.syncQueueCount)),
}));

vi.mock("@/lib/licensing/licensing-manager", () => ({
  checkLicenseStatus: vi.fn(() => Promise.resolve(state.license)),
}));

vi.mock("@/lib/db/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db/core")>()),
  isTauri: () => state.isTauri,
}));

vi.mock("@/lib/utils/platform", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/utils/platform")>()),
  isStandalonePwa: () => state.isStandalonePwa,
}));

const promptPinWidget = vi.fn();
vi.mock("@/lib/hooks/use-widget-pin-prompt", () => ({
  useWidgetPinPrompt: () => ({
    showWidgetPrompt: state.showWidgetPrompt,
    promptPinWidget,
  }),
}));

import { useActionCenterAlerts } from "@/lib/hooks/use-action-center-alerts";
import { checkLicenseStatus } from "@/lib/licensing/licensing-manager";

const FULL_STORE = {
  name: "Pharma",
  address: "1 Road",
  phone: "080",
  email: "a@b.c",
  logo_url: "/l.png",
  registration_number: "RC1",
  tax_number: "TIN1",
  store_type: "supermarket",
};
const DAY = 24 * 60 * 60 * 1000;

describe("useActionCenterAlerts", () => {
  beforeEach(() => {
    Object.assign(state, {
      isAuthenticated: true,
      isAdmin: true,
      role: "store_owner",
      storeProfile: { ...FULL_STORE },
      staffCount: 3,
      syncQueueCount: 0,
      license: null,
      showWidgetPrompt: false,
      isTauri: true,
      isStandalonePwa: false,
      payables: { overdueCount: 0, overdueTotal: 0, dueSoonCount: 0, dueSoonTotal: 0 },
    });
    promptPinWidget.mockClear();
  });

  function wrapper({ children }: { children: ReactNode }) {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return React.createElement(QueryClientProvider, { client: queryClient }, children);
  }

  async function alerts(
    counts: { oversold?: number; oversoldProduct?: string; owed?: number; owedProduct?: string } = {},
  ) {
    const { result } = renderHook(
      () => useActionCenterAlerts(counts.oversold ?? 0, counts.oversoldProduct, counts.owed ?? 0, counts.owedProduct),
      { wrapper },
    );
    await waitFor(() => expect(result.current).toBeDefined());
    await waitFor(() => expect(result.current.some((a) => a.id === "no-staff")).toBe(state.staffCount === 0));
    return result;
  }

  const ids = (list: { id: string }[]) => list.map((a) => a.id);

  it("shows a non-admin nothing at all, however bad the inventory looks", async () => {
    state.isAdmin = false;
    const result = await alerts({ oversold: 9, owed: 9 });
    expect(result.current).toEqual([]);
  });

  it("keeps a warning up while units are owed to customers, pointing at the deliveries to receive", async () => {
    let result = await alerts({ owed: 1, owedProduct: "Cement 50kg" });
    const alert = result.current.find((a) => a.id === "owed-units");
    expect(alert?.priority).toBe("warning");
    expect(alert?.title).toBe("1 Product Owed");
    expect(alert?.description).toContain("Cement 50kg");
    expect(alert?.actionRoute).toBe("/inventory/catalog?status=stock_owed");

    result = await alerts();
    expect(ids(result.current)).not.toContain("owed-units");
  });

  it("raises a critical cloud-sync alert only when no cloud account is linked", async () => {
    state.isAuthenticated = false;
    let result = await alerts();
    expect(ids(result.current)).toContain("cloud-sync");
    expect(result.current.find((a) => a.id === "cloud-sync")?.priority).toBe("critical");

    state.isAuthenticated = true;
    result = await alerts();
    expect(ids(result.current)).not.toContain("cloud-sync");
  });

  it("raises a critical no-staff alert when the store has no staff PINs", async () => {
    state.staffCount = 0;
    const result = await alerts();
    const alert = result.current.find((a) => a.id === "no-staff");
    expect(alert?.priority).toBe("critical");
    expect(alert?.actionRoute).toBe("/settings/staff");
  });

  it("leaves the trial, profile, install, supplier payments and unsent changes to the cards that already show them", async () => {
    state.license = { isValid: true, tier: "pro", isTrial: true, expiryDate: new Date(Date.now() + 3 * DAY).toISOString() };
    state.storeProfile = { name: "Pharma", store_type: "supermarket" };
    state.isTauri = false;
    state.payables = { overdueCount: 2, overdueTotal: 50000, dueSoonCount: 1, dueSoonTotal: 8000 };
    state.syncQueueCount = 4;
    const result = await alerts();
    await waitFor(() => expect(checkLicenseStatus).toHaveBeenCalled());
    await act(async () => {});
    expect(result.current).toEqual([]);
  });

  it("raises a critical setup alert when there is no store profile at all", async () => {
    state.storeProfile = null;
    const result = await alerts();
    const alert = result.current.find((a) => a.id === "profile-missing");
    expect(alert?.priority).toBe("critical");
  });

  it("raises a critical expired-subscription alert for an invalid paid licence", async () => {
    state.license = { isValid: false, tier: "pro", isTrial: false, expiryDate: null };
    const result = await alerts();
    await waitFor(() =>
      expect(ids(result.current)).toContain("subscription-expired"),
    );
    expect(
      result.current.find((a) => a.id === "subscription-expired")?.priority,
    ).toBe("critical");
  });

  it("sends the owner to Billing to renew, and an Admin without Manage billing to the account manager", async () => {
    state.license = { isValid: false, tier: "pro", isTrial: false, expiryDate: null };
    const owner = await alerts();
    await waitFor(() => expect(ids(owner.current)).toContain("subscription-expired"));
    expect(owner.current.find((a) => a.id === "subscription-expired")).toMatchObject({
      actionLabel: "Renew Now",
      actionRoute: "/settings/billing",
    });

    state.role = "admin";
    const admin = await alerts();
    await waitFor(() => expect(ids(admin.current)).toContain("subscription-expired"));
    expect(admin.current.find((a) => a.id === "subscription-expired")).toMatchObject({
      actionLabel: "Contact account manager",
      actionRoute: "/settings/help-support#contact-specialist",
    });
  });

  it("stays quiet about the subscription for a plain free, non-trial licence", async () => {
    state.license = { isValid: false, tier: "free", isTrial: false, expiryDate: null };
    const result = await alerts();
    expect(ids(result.current)).not.toContain("subscription-expired");
    expect(ids(result.current)).not.toContain("subscription-expiring");
  });

  it("counts the days left on an expiring paid licence", async () => {
    state.license = {
      isValid: true,
      tier: "pro",
      isTrial: false,
      expiryDate: new Date(Date.now() + 3 * DAY + 60_000).toISOString(),
    };
    const result = await alerts();
    await waitFor(() =>
      expect(ids(result.current)).toContain("subscription-expiring"),
    );
    expect(result.current.find((a) => a.id === "subscription-expiring")?.title).toBe(
      "Expiring (3 Days Left)",
    );
  });

  it("stays quiet about a paid licence still more than a week from expiry", async () => {
    state.license = {
      isValid: true,
      tier: "pro",
      isTrial: false,
      expiryDate: new Date(Date.now() + 8 * DAY).toISOString(),
    };
    const result = await alerts();
    expect(ids(result.current)).not.toContain("subscription-expiring");
  });

  it("pluralizes the oversold count, marks it critical and raises nothing while it is zero", async () => {
    let result = await alerts({ oversold: 3 });
    const oversold = result.current.find((a) => a.id === "oversold");
    expect(oversold?.title).toBe("3 Items Sold Out");
    expect(oversold?.priority).toBe("critical");

    result = await alerts();
    expect(ids(result.current)).not.toContain("oversold");
  });

  it("uses 'Oversold' when sell-at-zero is enabled and capitalizes the product name", async () => {
    state.storeProfile = { ...state.storeProfile, allow_sale_without_stock: 1 };
    const result = await alerts({ oversold: 1, oversoldProduct: "ampoul vellmax 20w" });
    const card = result.current.find((a) => a.id === "oversold");
    expect(card?.title).toBe("1 Item Oversold");
    expect(card?.description).toBe("Ampoul Vellmax 20w — stock floored at zero.");
  });

  it("keeps the generic oversold description for several products, or no name", async () => {
    let result = await alerts({ oversold: 2, oversoldProduct: "ampoul vellmax 20w" });
    expect(result.current.find((a) => a.id === "oversold")?.description).toBe(
      "Stock floored at zero — reconcile now.",
    );
    result = await alerts({ oversold: 1 });
    expect(result.current.find((a) => a.id === "oversold")?.description).toBe(
      "Stock floored at zero — reconcile now.",
    );
  });

  it("offers the widget prompt as a handler rather than a route", async () => {
    state.showWidgetPrompt = true;
    const result = await alerts();
    const alert = result.current.find((a) => a.id === "add-widget");
    expect(alert?.actionRoute).toBeUndefined();
    alert?.onAction?.();
    expect(promptPinWidget).toHaveBeenCalled();
  });

  it("withholds the widget prompt from a session with no cloud account", async () => {
    state.showWidgetPrompt = true;
    state.isAuthenticated = false;
    const result = await alerts();
    expect(ids(result.current)).not.toContain("add-widget");
  });

  it("sorts alerts critical first, then warning, then info", async () => {
    state.showWidgetPrompt = true;
    const result = await alerts({ owed: 2, oversold: 1 });
    const priorities = result.current.map((a) => a.priority);
    const weight = { critical: 3, warning: 2, info: 1, success: 0 } as const;
    expect(priorities.length).toBeGreaterThan(2);
    for (let i = 1; i < priorities.length; i++) {
      expect(weight[priorities[i - 1]]).toBeGreaterThanOrEqual(weight[priorities[i]]);
    }
    expect(priorities[0]).toBe("critical");
    expect(priorities[priorities.length - 1]).toBe("info");
  });
});
