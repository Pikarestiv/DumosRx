import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import initSqlJs, { type Database } from "sql.js";
import type { BranchesTodayResponse, BranchTodayEntry } from "@/lib/types/store";

vi.mock("idb-keyval", () => ({ get: vi.fn(() => Promise.resolve(undefined)), set: vi.fn(() => Promise.resolve(undefined)) }));

type Group = { userId: string; permissions: string[] } | null;
const env = vi.hoisted(() => ({
  user: { id: "u-owner", role: "store_owner" } as { id: string; role: string },
  permissionGroup: null as Group,
  stores: [] as { id: string; name: string; currency: string }[],
  multiStorePlan: true,
}));
vi.mock("@/lib/context/auth-context", () => ({
  useAuth: () => ({ user: env.user, permissionGroup: env.permissionGroup, isCloudLinked: true }),
}));
vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({ availableStores: env.stores, activeStoreId: "s-here", storeType: "supermarket" }),
}));
vi.mock("@/lib/hooks/use-feature-gate", () => ({ useFeatureGate: () => ({ canManageMultiStore: env.multiStorePlan }) }));

const getBranchesToday = vi.fn<() => Promise<BranchesTodayResponse>>();
vi.mock("@/lib/api/client", () => ({ apiClient: { getBranchesToday: () => getBranchesToday() } }));

const NOW = new Date(2026, 11, 29, 15, 0, 0);
const store = (id: string, name: string, currency = "NGN") => ({ id, name, currency });
const entry = (store_id: string, name: string, sales_count: number, gross_sales: number, currency = "NGN"): BranchTodayEntry => ({
  store_id, name, currency, sales_count, gross_sales, last_sync_at: new Date(NOW.getTime() - 20 * 60_000).toISOString(),
});
const response = (branches: BranchTodayEntry[]): BranchesTodayResponse => ({ branches, total_branches: branches.length });
const setOnline = (online: boolean) => Object.defineProperty(window.navigator, "onLine", { configurable: true, get: () => online });

describe("DashboardBranchesToday", () => {
  let db: Database;
  let DashboardBranchesToday: typeof import("@/components/dashboard/dashboard-branches-today").DashboardBranchesToday;
  let writeBranchesTodayCache: typeof import("@/lib/utils/branches-today").writeBranchesTodayCache;

  beforeAll(async () => {
    const core = await import("@/lib/db/core");
    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    const { runSchemaMigrations, makeSqlJsAdapter } = await import("@/lib/db/schema-migrations");
    await runSchemaMigrations(makeSqlJsAdapter(db));
    core.__setDatabaseForTesting(db);
    core.setActiveStoreId("s-here");
    ({ DashboardBranchesToday } = await import("@/components/dashboard/dashboard-branches-today"));
    ({ writeBranchesTodayCache } = await import("@/lib/utils/branches-today"));
  }, 30000);

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    db.run("DELETE FROM sales;");
    localStorage.clear();
    setOnline(true);
    getBranchesToday.mockReset();
    env.user = { id: "u-owner", role: "store_owner" };
    env.permissionGroup = null;
    env.multiStorePlan = true;
    env.stores = [store("s-here", "Pikalocal Store"), store("s-two", "Pikalocal 2")];
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  const localSale = (id: string, total: number, storeId = "s-here") =>
    db.run(
      `INSERT INTO sales (id, transaction_number, store_id, user_id, payment_method, total_amount, subtotal, transaction_date, _deleted)
       VALUES (?, ?, ?, 'u-owner', 'cash', ?, ?, ?, 0)`,
      [id, `TXN-${id}`, storeId, total, total, new Date(2026, 11, 29, 10, 0).toISOString()],
    );

  const renderCard = () =>
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
        <DashboardBranchesToday />
      </QueryClientProvider>,
    );
  const card = () => screen.getByRole("region", { name: "Branches today" });
  const rowOf = (el: HTMLElement) => {
    const li = el.closest("li");
    if (!li) throw new Error("not inside a branch row");
    return li;
  };
  const headerText = () => screen.getByRole("heading", { name: "Branches today" }).parentElement?.textContent;

  it("is not shown, and asks the cloud nothing, for a shop with one branch", async () => {
    env.stores = [store("s-here", "Pikalocal Store")];
    const { container } = renderCard();
    await waitFor(() => expect(container.textContent).toBe(""));
    expect(getBranchesToday).not.toHaveBeenCalled();
  });

  it("is not shown, and asks the cloud nothing, for a cashier who can open two branches", async () => {
    env.user = { id: "u-cashier", role: "sales_staff" };
    env.permissionGroup = { userId: "u-cashier", permissions: ["process_sales"] };
    const { container } = renderCard();
    await waitFor(() => expect(container.textContent).toBe(""));
    expect(getBranchesToday).not.toHaveBeenCalled();
  });

  it("is not shown on a plan without multiple stores", async () => {
    env.multiStorePlan = false;
    const { container } = renderCard();
    await waitFor(() => expect(container.textContent).toBe(""));
    expect(getBranchesToday).not.toHaveBeenCalled();
  });

  it("shows this branch from the till and the others from the cloud, with a combined total", async () => {
    localSale("a", 50_000);
    localSale("b", 36_450);
    localSale("elsewhere", 999, "s-two");
    getBranchesToday.mockResolvedValue(response([entry("s-here", "Pikalocal Store", 1, 10), entry("s-two", "Pikalocal 2", 19, 52_100)]));
    renderCard();

    const here = await screen.findByText("2 sales · up to now");
    expect(within(rowOf(here)).getByText("₦86,450")).toBeTruthy();
    expect(within(rowOf(here)).getByText("This branch")).toBeTruthy();
    const other = rowOf(await screen.findByText("Pikalocal 2"));
    expect(other.textContent).toContain("19 sales · Synced 20 minutes ago, 29/12/2026 02:40 PM");
    expect(within(other).getByText("₦52,100")).toBeTruthy();
    expect(within(card()).getByText("₦138,550")).toBeTruthy();
    expect(screen.queryByText(/Last updated/)).toBeNull();
  });

  it("shows this branch and the top three by sales when there are more than four, then lists them all", async () => {
    env.stores = ["s-here", "s-b", "s-c", "s-d", "s-e", "s-f"].map((id) => store(id, `Branch ${id}`));
    getBranchesToday.mockResolvedValue(
      response([entry("s-b", "B", 3, 900), entry("s-c", "C", 40, 100), entry("s-d", "D", 12, 5), entry("s-e", "E", 7, 70), entry("s-f", "F", 1, 1)]),
    );
    renderCard();

    await screen.findByText(/40 sales/);
    const names = within(card()).getAllByRole("listitem").map((li) => li.querySelector("p span")?.textContent);
    expect(names).toEqual(["Branch s-here", "Branch s-c", "Branch s-d", "Branch s-e"]);

    fireEvent.click(screen.getByRole("button", { name: "See all 6 branches" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getAllByRole("listitem")).toHaveLength(6);
    expect(within(dialog).getByText("Branch s-f")).toBeTruthy();
  });

  it("shows no combined total when the branches use different currencies", async () => {
    env.stores = [store("s-here", "Lagos", "NGN"), store("s-two", "London", "GBP")];
    localSale("a", 1000);
    getBranchesToday.mockResolvedValue(response([entry("s-two", "London", 2, 40, "GBP")]));
    renderCard();

    expect(await screen.findByText("£40")).toBeTruthy();
    expect(await screen.findByText("₦1,000")).toBeTruthy();
    expect(headerText()).toBe("Branches today");
  });

  it("keeps the other branches when one has no cloud figure, and leaves the total out", async () => {
    env.stores = [store("s-here", "Here"), store("s-two", "Two"), store("s-three", "Three")];
    getBranchesToday.mockResolvedValue(response([entry("s-two", "Two", 4, 400)]));
    renderCard();

    expect(await screen.findByText("₦400")).toBeTruthy();
    expect(within(rowOf(screen.getByText("Three"))).getByText("Figures not available")).toBeTruthy();
    expect(headerText()).toBe("Branches today");
  });

  it("offline, shows the last known figures with the time they were fetched and asks nothing", async () => {
    setOnline(false);
    localSale("a", 300);
    writeBranchesTodayCache("u-owner", {
      fetchedAt: new Date(2026, 11, 29, 13, 41).toISOString(),
      data: response([entry("s-two", "Pikalocal 2", 19, 52_100)]),
    });
    renderCard();

    expect(await screen.findByText("₦52,100")).toBeTruthy();
    expect(screen.getByText("Last updated 29/12/2026 01:41 PM")).toBeTruthy();
    expect(getBranchesToday).not.toHaveBeenCalled();
  });

  it("offline with nothing cached, says so instead of loading forever", async () => {
    setOnline(false);
    renderCard();

    expect(await screen.findByText("Needs a connection")).toBeTruthy();
    expect(screen.queryByText(/₦0/)).toBeNull();
  });

  it("when the cloud fails with nothing cached, stops loading and keeps this branch", async () => {
    localSale("a", 700);
    getBranchesToday.mockRejectedValue(new Error("500"));
    renderCard();

    expect(await screen.findByText("Figures not available")).toBeTruthy();
    expect(screen.getByText("₦700")).toBeTruthy();
  });

  it("never shows one user's cached figures to another user on the same device", async () => {
    setOnline(false);
    writeBranchesTodayCache("u-owner", { fetchedAt: NOW.toISOString(), data: response([entry("s-two", "Pikalocal 2", 19, 52_100)]) });
    env.user = { id: "u-manager", role: "manager" };
    env.permissionGroup = { userId: "u-manager", permissions: ["view_reports"] };
    renderCard();

    expect(await screen.findByText("Needs a connection")).toBeTruthy();
    expect(screen.queryByText("₦52,100")).toBeNull();
  });

  it("stores what it fetched for this user, so it is there next time offline", async () => {
    getBranchesToday.mockResolvedValue(response([entry("s-two", "Pikalocal 2", 5, 2_500)]));
    const otherRowText = async () => rowOf(await screen.findByText("Pikalocal 2")).textContent;
    renderCard();
    await waitFor(async () => expect(await otherRowText()).toContain("₦2,500"));
    cleanup();

    setOnline(false);
    renderCard();
    expect(await otherRowText()).toContain("₦2,500");
    expect(screen.getByText("Last updated 29/12/2026 03:00 PM")).toBeTruthy();
  });
});
