import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Database } from "sql.js";
import { buildSetupRows, type SetupInputs } from "@/lib/utils/dashboard-setup";

vi.mock("idb-keyval", () => ({ get: vi.fn(() => Promise.resolve(undefined)), set: vi.fn(() => Promise.resolve(undefined)) }));
const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const auth = vi.hoisted(() => ({
  current: {
    user: { id: "u-owner", role: "store_owner" } as { id: string; role: string },
    permissionGroup: null as { userId: string; permissions: string[] } | null,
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

  it("stays hidden for 30 days after the cross, then returns if something is unfinished", () => {
    const hiddenAt = (daysAgo: number) => new Date(NOW.getTime() - daysAgo * DAY).toISOString();
    expect(ids({ hiddenAt: hiddenAt(1) })).toEqual([]);
    expect(ids({ hiddenAt: hiddenAt(29.9) })).toEqual([]);
    expect(ids({ hiddenAt: hiddenAt(30) })).toEqual(["business-info", "expiry-dates", "install"]);
    expect(ids({ hiddenAt: hiddenAt(31), profilePercentage: 100, missingExpiryCount: 0, installed: true })).toEqual([]);
    expect(ids({ hiddenAt: "not a date" })).toEqual(["business-info", "expiry-dates", "install"]);
  });

  it("brings the trial back when its last week starts after the card was hidden, but not when hidden during it", () => {
    const tenDaysAgo = new Date(NOW.getTime() - 10 * DAY).toISOString();
    expect(ids({ hiddenAt: tenDaysAgo, trial: trialEndingIn(3) })).toEqual(["trial"]);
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
    db.run("DELETE FROM products; DELETE FROM stock_batches; DELETE FROM stores;");
    localStorage.clear();
    push.mockClear();
    store.profile = { ...COMPLETE_PROFILE, logo_url: "" };
    auth.current = { user: { id: "u-owner", role: "store_owner" }, permissionGroup: null };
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

  it("hides for this user only after the cross, and comes back for someone else on the device", async () => {
    renderCard();
    fireEvent.click(await screen.findByRole("button", { name: "Hide this card" }));
    expect(screen.queryByRole("heading", { name: "Finish setting up" })).toBeNull();
    cleanup();

    renderCard();
    expect(screen.queryByRole("heading", { name: "Finish setting up" })).toBeNull();
    cleanup();

    auth.current = { user: { id: "u-manager", role: "manager" }, permissionGroup: { userId: "u-manager", permissions: ["manage_store_settings"] } };
    renderCard();
    expect(await screen.findByRole("heading", { name: "Finish setting up" })).toBeTruthy();
  });

  it("is never shown to staff without manage_store_settings or billing", async () => {
    auth.current = { user: { id: "u-cashier", role: "sales_staff" }, permissionGroup: { userId: "u-cashier", permissions: ["process_sales"] } };
    const { container } = renderCard();
    await waitFor(() => expect(container.textContent).toBe(""));
  });
});
