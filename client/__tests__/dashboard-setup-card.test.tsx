import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Database } from "sql.js";
import { buildSetupRows, type SetupInputs } from "@/lib/utils/dashboard-setup";

vi.mock("idb-keyval", () => ({ get: vi.fn(() => Promise.resolve(undefined)), set: vi.fn(() => Promise.resolve(undefined)) }));
const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
const widget = vi.hoisted(() => ({ show: false, promptPinWidget: vi.fn() }));
vi.mock("@/lib/hooks/use-widget-pin-prompt", () => ({
  useWidgetPinPrompt: () => ({ showWidgetPrompt: widget.show, promptPinWidget: widget.promptPinWidget }),
}));

const auth = vi.hoisted(() => ({
  current: {
    user: { id: "u-owner", role: "store_owner" } as { id: string; role: string },
    permissionGroup: null as { userId: string; permissions: string[] } | null,
    isAuthenticated: true,
  },
}));
vi.mock("@/lib/context/auth-context", () => ({ useAuth: () => auth.current }));

const COMPLETE_PROFILE = {
  id: "s1",
  name: "Pikalocal",
  store_type: "supermarket",
  logo_url: "logo.png",
  address: "1 Road",
  phone: "080",
  email: "a@b.c",
  registration_number: "RC1",
  tax_number: "TIN1",
};
const store = vi.hoisted(() => ({ profile: {} as Record<string, string> }));
vi.mock("@/lib/context/store-context", () => ({ useStore: () => ({ storeProfile: store.profile, storeType: "supermarket" }) }));

const DAY = 86_400_000;
const NOW = new Date("2026-12-29T10:00:00Z");

const base: SetupInputs = {
  now: NOW,
  canManageSettings: true,
  canManageBilling: true,
  profilePercentage: 13,
  missingExpiryCount: 2359,
  installed: false,
  trial: null,
  hiddenAt: null,
  isAdmin: false,
  hasStoreProfile: true,
  cloudLinked: true,
  staffCount: 2,
  widgetPrompt: false,
  tracksExpiry: true,
};
const ids = (input: Partial<SetupInputs>) => buildSetupRows({ ...base, ...input }).map((row) => row.id);
const trialEndingIn = (days: number) => ({ isTrial: true, expiryDate: new Date(NOW.getTime() + days * DAY).toISOString() });

describe("Finish setting up rows", () => {
  it("lists only what is still unfinished, and nothing once everything is done", () => {
    expect(ids({})).toEqual(["business-info", "expiry-dates", "install"]);
    expect(ids({ profilePercentage: 100 })).toEqual(["expiry-dates", "install"]);
    expect(ids({ missingExpiryCount: 0, installed: true })).toEqual(["business-info"]);
    expect(ids({ profilePercentage: 100, missingExpiryCount: 0, installed: true })).toEqual([]);
  });

  it("shows setup rows only to people who manage store settings", () => {
    expect(ids({ canManageSettings: false, canManageBilling: false })).toEqual([]);
    expect(ids({ canManageSettings: false, trial: trialEndingIn(3) })).toEqual(["trial"]);
  });

  it("puts the trial first, only in its last 7 days and only for billing access", () => {
    expect(ids({ trial: trialEndingIn(3) })[0]).toBe("trial");
    expect(buildSetupRows({ ...base, trial: trialEndingIn(2.5) })[0]).toEqual({ id: "trial", daysLeft: 3 });
    expect(ids({ trial: trialEndingIn(7) })).toContain("trial");
    expect(ids({ trial: trialEndingIn(7.01) })).not.toContain("trial");
    expect(ids({ trial: trialEndingIn(-0.1) })).not.toContain("trial");
    expect(ids({ trial: { isTrial: false, expiryDate: trialEndingIn(3).expiryDate } })).not.toContain("trial");
    expect(ids({ trial: { isTrial: true, expiryDate: null } })).not.toContain("trial");
    expect(ids({ trial: trialEndingIn(3), canManageBilling: false })).not.toContain("trial");
  });

  it("stays hidden for 7 days after the cross, then returns if something is unfinished", () => {
    const hiddenAt = (daysAgo: number) => new Date(NOW.getTime() - daysAgo * DAY).toISOString();
    expect(ids({ hiddenAt: hiddenAt(1) })).toEqual([]);
    expect(ids({ hiddenAt: hiddenAt(6.9) })).toEqual([]);
    expect(ids({ hiddenAt: hiddenAt(7) })).toEqual(["business-info", "expiry-dates", "install"]);
    expect(ids({ hiddenAt: hiddenAt(8), profilePercentage: 100, missingExpiryCount: 0, installed: true })).toEqual([]);
    expect(ids({ hiddenAt: "not a date" })).toEqual(["business-info", "expiry-dates", "install"]);
  });

  it("drops the expiry dates row for a shop that has turned expiry warnings off", () => {
    expect(ids({ tracksExpiry: false })).toEqual(["business-info", "install"]);
  });

  it("lists the missing store profile, cloud account, staff and widget for an admin only, and hides them with the cross", () => {
    const missing = { isAdmin: true, hasStoreProfile: false, cloudLinked: false, staffCount: 0, widgetPrompt: true, profilePercentage: 100, missingExpiryCount: 0, installed: true };
    expect(ids(missing)).toEqual(["store-profile", "cloud-account", "no-staff"]);
    expect(ids({ ...missing, cloudLinked: true })).toEqual(["store-profile", "no-staff", "widget"]);
    expect(ids({ ...missing, isAdmin: false })).toEqual([]);
    expect(ids({ ...missing, staffCount: undefined, widgetPrompt: false, cloudLinked: true, hasStoreProfile: true })).toEqual([]);
    expect(ids({ ...missing, hiddenAt: new Date(NOW.getTime() - DAY).toISOString() })).toEqual([]);
    expect(ids({ ...missing, canManageSettings: false })).toEqual(["store-profile", "cloud-account", "no-staff"]);
  });

  it("brings the trial back when its last week starts after the card was hidden, but not when hidden during it", () => {
    const sixDaysAgo = new Date(NOW.getTime() - 6 * DAY).toISOString();
    expect(ids({ hiddenAt: sixDaysAgo, trial: trialEndingIn(3) })).toEqual(["trial"]);
    const yesterday = new Date(NOW.getTime() - DAY).toISOString();
    expect(ids({ hiddenAt: yesterday, trial: trialEndingIn(3) })).toEqual([]);
  });
});

describe("DashboardSetupCard", () => {
  let db: Database;
  let DashboardSetupCard: typeof import("@/components/dashboard/dashboard-setup-card").DashboardSetupCard;

  beforeAll(async () => {
    const { createFinanceReportsDb } = await import("./helpers/finance-reports-db");
    db = await createFinanceReportsDb();
    ({ DashboardSetupCard } = await import("@/components/dashboard/dashboard-setup-card"));
  });

  beforeEach(() => {
    db.run("DELETE FROM products; DELETE FROM stock_batches; DELETE FROM stores; DELETE FROM users;");
    localStorage.clear();
    push.mockClear();
    store.profile = { ...COMPLETE_PROFILE, logo_url: "" };
    auth.current = { user: { id: "u-owner", role: "store_owner" }, permissionGroup: null, isAuthenticated: true };
    widget.show = false;
    widget.promptPinWidget.mockClear();
  });

  afterEach(cleanup);

  const renderCard = () =>
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
        <DashboardSetupCard />
      </QueryClientProvider>,
    );

  it("counts batches with no expiry from the local database and opens them filtered", async () => {
    db.run(`INSERT INTO products (id, name, selling_price) VALUES ('p1', 'omo', 100)`);
    db.run(`INSERT INTO stock_batches (id, product_id, quantity, expiry_date) VALUES
      ('b1', 'p1', 5, NULL), ('b2', 'p1', 3, ''), ('b3', 'p1', 0, NULL), ('b4', 'p1', 4, '2027-06-01')`);
    renderCard();

    fireEvent.click(await screen.findByRole("button", { name: /2 batches have none/ }));
    expect(push).toHaveBeenCalledWith("/inventory/catalog?status=missing_expiry");
    expect(screen.getByRole("button", { name: /Business info.*86% done/ })).toBeTruthy();
  });

  it("offers shops whose goods never expire the setting that removes the expiry row for good", async () => {
    db.run(`INSERT INTO products (id, name, selling_price) VALUES ('p1', 'nails', 100)`);
    db.run(`INSERT INTO stock_batches (id, product_id, quantity, expiry_date) VALUES ('b1', 'p1', 5, NULL)`);
    renderCard();
    const optOut = await screen.findByRole("link", { name: "Goods don't expire? Turn off expiry warnings" });
    expect(optOut.getAttribute("href")).toBe("/settings/stock-alerts");
    cleanup();

    store.profile = { ...store.profile, expiry_warning: 0 as unknown as string };
    renderCard();
    expect(await screen.findByRole("button", { name: /Business info/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Expiry dates/ })).toBeNull();
    expect(screen.queryByRole("link", { name: /Turn off expiry warnings/ })).toBeNull();
  });

  it("hides for this user only after the cross, and comes back for someone else on the device", async () => {
    renderCard();
    fireEvent.click(await screen.findByRole("button", { name: "Hide this card" }));
    expect(screen.queryByRole("heading", { name: "Finish setting up" })).toBeNull();
    cleanup();

    renderCard();
    expect(screen.queryByRole("heading", { name: "Finish setting up" })).toBeNull();
    cleanup();

    auth.current = { user: { id: "u-manager", role: "manager" }, permissionGroup: { userId: "u-manager", permissions: ["manage_store_settings"] }, isAuthenticated: true };
    renderCard();
    expect(await screen.findByRole("heading", { name: "Finish setting up" })).toBeTruthy();
  });

  it("is never shown to staff without manage_store_settings or billing", async () => {
    auth.current = { user: { id: "u-cashier", role: "sales_staff" }, permissionGroup: { userId: "u-cashier", permissions: ["process_sales"] }, isAuthenticated: false };
    const { container } = renderCard();
    await waitFor(() => expect(container.textContent).toBe(""));
  });

  it("sends an owner with no staff, no cloud account or the Android widget to where each is fixed", async () => {
    auth.current = { ...auth.current, isAuthenticated: false };
    widget.show = true;
    renderCard();

    fireEvent.click(await screen.findByRole("button", { name: /Staff accounts.*Create staff PINs/ }));
    expect(push).toHaveBeenCalledWith("/settings/staff");
    fireEvent.click(screen.getByRole("button", { name: /Cloud account/ }));
    expect(push).toHaveBeenCalledWith("/settings/cloud");
    expect(screen.queryByRole("button", { name: /Home screen widget/ })).toBeNull();
    cleanup();

    auth.current = { ...auth.current, isAuthenticated: true };
    renderCard();
    fireEvent.click(await screen.findByRole("button", { name: /Home screen widget/ }));
    expect(widget.promptPinWidget).toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: /Cloud account/ })).toBeNull();
  });

  it("asks for a store profile when the store has none, instead of a business-info percentage", async () => {
    store.profile = null as unknown as Record<string, string>;
    db.run(`INSERT INTO users (id, username, role, is_active, _deleted) VALUES ('u2', 'ada', 'sales_staff', 1, 0)`);
    renderCard();
    fireEvent.click(await screen.findByRole("button", { name: /Store profile/ }));
    expect(push).toHaveBeenCalledWith("/settings/business-info");
    expect(screen.queryByRole("button", { name: /Business info/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Staff accounts/ })).toBeNull();
  });

  it("keeps the admin-only rows from a manager who only manages store settings", async () => {
    auth.current = { user: { id: "u-m", role: "manager" }, permissionGroup: { userId: "u-m", permissions: ["manage_store_settings"] }, isAuthenticated: false };
    renderCard();
    expect(await screen.findByRole("heading", { name: "Finish setting up" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Staff accounts|Cloud account/ })).toBeNull();
  });
});
