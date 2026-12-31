import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import React from "react";
import { render, screen, waitFor, within, cleanup, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import initSqlJs, { type Database } from "sql.js";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
  del: vi.fn(() => Promise.resolve(undefined)),
}));

const state = vi.hoisted(() => ({
  user: { id: "owner", role: "store_owner" } as { id: string; role: string },
  group: null as { permissions: string[]; userId: string } | null,
  profile: {} as Record<string, unknown>,
  getOnlineOrders: vi.fn(),
}));

vi.mock("@/lib/context/auth-context", () => ({
  useAuth: () => ({ user: state.user, permissionGroup: state.group, isAuthenticated: true }),
}));
vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({ storeProfile: state.profile, storeType: "pharmacy", t: (s: string) => s }),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/dashboard",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/lib/api/client", () => ({ apiClient: { getOnlineOrders: state.getOnlineOrders } }));
vi.mock("@/components/dashboard/did-you-know-card", () => ({ DidYouKnowCard: () => <aside>Tip slot</aside> }));
vi.mock("@/components/dashboard/dashboard-recent-activity-slot", () => ({ DashboardRecentActivitySlot: () => <aside>Activity slot</aside> }));
vi.mock("@/components/dashboard/dashboard-setup-card", () => ({ DashboardSetupCard: () => <aside>Setup slot</aside> }));
vi.mock("@/components/dashboard/dashboard-branches-today", () => ({ DashboardBranchesToday: () => <aside>Branches slot</aside> }));

const STORE = "store-a";
const local = (y: number, m: number, d: number, h: number, min = 0) => new Date(y, m - 1, d, h, min).toISOString();
const NOW = new Date(2026, 11, 29, 15, 0, 0);

describe("dashboard redesign", () => {
  let db: Database;
  let core: typeof import("@/lib/db/core");
  let DashboardOverview: typeof import("@/components/dashboard/dashboard-overview").DashboardOverview;

  beforeAll(async () => {
    core = await import("@/lib/db/core");
    ({ DashboardOverview } = await import("@/components/dashboard/dashboard-overview"));
    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    const { runSchemaMigrations, makeSqlJsAdapter } = await import("@/lib/db/schema-migrations");
    await runSchemaMigrations(makeSqlJsAdapter(db));
    core.__setDatabaseForTesting(db);
  }, 30000);

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    db.run(
      "DELETE FROM products; DELETE FROM stock_batches; DELETE FROM sales; DELETE FROM sale_items; DELETE FROM returns; DELETE FROM return_items; DELETE FROM expenses; DELETE FROM held_transactions;",
    );
    core.setActiveStoreId(STORE);
    state.user = { id: "owner", role: "store_owner" };
    state.group = null;
    state.profile = { id: STORE, currency: "NGN", expiry_warning_days: 90, uppercase_display_enabled: 0, online_store_enabled: 0 };
    state.getOnlineOrders.mockReset();
    localStorage.clear();
    Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  const product = (id: string, name: string, reorder = 0) =>
    db.run("INSERT INTO products (id, name, reorder_level, store_id, _deleted) VALUES (?, ?, ?, ?, 0)", [id, name, reorder, STORE]);
  const batch = (id: string, productId: string, qty: number, expiry: string | null, cost = 10, price = 20) =>
    db.run(
      "INSERT INTO stock_batches (id, product_id, batch_number, quantity, cost_price, selling_price, expiry_date, is_active, store_id, _deleted) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, 0)",
      [id, productId, id, qty, cost, price, expiry, STORE],
    );
  const sale = (id: string, user: string, method: string, total: number, at: string) =>
    db.run(
      `INSERT INTO sales (id, transaction_number, store_id, user_id, payment_method, total_amount, subtotal, transaction_date, created_at, _deleted)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
      [id, `TXN-${id}`, STORE, user, method, total, total, at, at],
    );
  const line = (id: string, saleId: string, productId: string, name: string, qty: number, unit: number, cost: number | null) =>
    db.run(
      "INSERT INTO sale_items (id, sale_id, product_id, product_name, quantity, unit_price, cost_price, total_price, store_id, _deleted) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)",
      [id, saleId, productId, name, qty, unit, cost, qty * unit, STORE],
    );
  const refund = (id: string, saleId: string, amount: number, at: string) =>
    db.run("INSERT INTO returns (id, sale_id, user_id, total_refunded, created_at, store_id, _deleted) VALUES (?, ?, 'owner', ?, ?, ?, 0)", [id, saleId, amount, at, STORE]);

  function seedBusyShop() {
    product("p-exp", "Amoxil");
    batch("b-exp", "p-exp", 4, "2026-12-01");
    product("p-out", "Panadol", 10);
    batch("b-out", "p-out", 0, null);
    product("p-low", "Vitamin C", 10);
    batch("b-low", "p-low", 3, "2026-12-30");
    product("p-ok", "Plaster");
    batch("b-ok", "p-ok", 500, null, 100, 150);

    sale("s1", "u1", "cash", 1000, local(2026, 12, 29, 9));
    line("l1", "s1", "p-out", "Panadol", 2, 500, 300);
    sale("s2", "u2", "transfer", 2000, local(2026, 12, 29, 10));
    line("l2", "s2", "p-low", "Vitamin C", 1, 2000, null);
    refund("r1", "s1", 500, local(2026, 12, 29, 12));
    sale("y1", "u1", "cash", 1000, local(2026, 12, 28, 10));
  }

  function renderDashboard() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    const view = render(
      <QueryClientProvider client={client}>
        <DashboardOverview />
      </QueryClientProvider>,
    );
    return { ...view, client };
  }

  const readKeys = (client: QueryClient) =>
    client.getQueryCache().findAll().filter((q) => q.state.dataUpdateCount > 0 || q.state.fetchStatus === "fetching").map((q) => q.queryKey);
  const card = (label: string) =>
    screen.getAllByText(label, { exact: true }).map((el) => el.closest("a")).find(Boolean) as HTMLElement;
  const attentionTitles = (region: HTMLElement) =>
    Array.from(region.querySelectorAll("a, button"))
      .map((el) => el.querySelector("span span")?.textContent)
      .filter(Boolean);

  it("shows an owner gross sales, the gap to yesterday so far, refunds, profit and a payment split that adds up", async () => {
    seedBusyShop();
    renderDashboard();

    const sales = await waitFor(() => {
      const el = card("Sales today");
      expect(el.textContent).toContain("₦3,000");
      return el;
    });
    expect(sales.textContent).toContain("₦2,000 ahead of yesterday");
    expect(sales.textContent).toContain("2 sales · ₦500 refunded");
    expect(sales.getAttribute("href")).toBe("/reports?tab=daily_close");

    const profit = card("Profit today");
    await waitFor(() => expect(profit.textContent).toContain("Leaves out 1 item with no cost price"));

    const paid = screen.getByRole("link", { name: /How customers paid/ });
    const amounts = within(paid).getAllByRole("definition").map((dd) => Number(dd.textContent?.replace(/[^\d.]/g, "")));
    expect(within(paid).getAllByRole("term").map((dt) => dt.textContent)).toEqual(["Cash", "Transfer"]);
    expect(amounts.reduce((a, b) => a + b, 0)).toBe(3000);

    const stock = card("Stock value");
    await waitFor(() => expect(stock.textContent).toContain("₦50,"));
    expect(stock.getAttribute("href")).toBe("/reports?tab=reports&report=stock_batches");
    expect(screen.queryByText(/Orders today/i)).toBeNull();
  });

  it("lists what needs attention most urgent first, with counts equal to the catalog lists they open", async () => {
    seedBusyShop();
    renderDashboard();
    const region = await screen.findByRole("region", { name: "Needs attention" });
    await waitFor(() => expect(within(region).getAllByRole("link")).toHaveLength(4));

    expect(attentionTitles(region)).toEqual([
      "1 product has expired stock",
      "1 item you sell often is out of stock",
      "1 product has stock expiring within 90 days",
      "1 item you sell often is running low",
    ]);
    expect(within(region).getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual([
      "/inventory/catalog?status=expired",
      "/inventory/catalog?status=sold_out_of_stock",
      "/inventory/catalog?status=expiring_soon",
      "/inventory/catalog?status=sold_low_stock",
    ]);
    expect(within(region).getByText("Worth ₦40 at cost. Take it off the shelf.")).toBeTruthy();
    expect(within(region).getByText("First: Vitamin C on 30/12/2026.")).toBeTruthy();

    const { getStockAttention } = await import("@/lib/db/queries/stock-attention");
    const lists = await getStockAttention(90);
    expect([lists.expired, lists.outOfStock, lists.expiring, lists.lowStock].map((l) => l.products.length)).toEqual([1, 1, 1, 1]);
  });

  it("puts online orders second while online and hides the row, without asking the server, when offline", async () => {
    seedBusyShop();
    const { setAuthToken } = await import("@/lib/storage-keys");
    setAuthToken("token");
    state.profile = { ...state.profile, online_store_enabled: 1 };
    state.getOnlineOrders.mockResolvedValue({
      orders: [
        { id: "o1", order_status: "pending", created_at: local(2026, 12, 29, 13, 34), total_amount: 1 },
        { id: "o2", order_status: "pending", created_at: local(2026, 12, 29, 14, 10), total_amount: 1 },
      ],
      has_more: false,
    });
    renderDashboard();
    const region = await screen.findByRole("region", { name: "Needs attention" });
    await waitFor(() => expect(attentionTitles(region)[1]).toBe("2 online orders to pack"));
    expect(attentionTitles(region)[0]).toBe("1 product has expired stock");
    cleanup();

    state.getOnlineOrders.mockClear();
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    renderDashboard();
    const offline = await screen.findByRole("region", { name: "Needs attention" });
    await waitFor(() => expect(within(offline).getAllByRole("link")).toHaveLength(4));
    expect(within(offline).queryByText(/online order/)).toBeNull();
    expect(state.getOnlineOrders).not.toHaveBeenCalled();
  });

  it("shows three attention rows on a phone, then the rest behind Show N more", async () => {
    product("e1", "A");
    batch("eb1", "e1", 1, "2026-12-01");
    product("x1", "B");
    batch("xb1", "x1", 1, "2027-01-10");
    for (const [id, name, qty] of [["o1", "C", 0], ["l1", "D", 2]] as const) {
      product(id, name, 5);
      batch(`b-${id}`, id, qty, null);
      sale(`s-${id}`, "owner", "cash", 10, local(2026, 12, 20, 10));
      line(`li-${id}`, `s-${id}`, id, name, 1, 10, 5);
    }
    renderDashboard();
    const region = await screen.findByRole("region", { name: "Needs attention" });
    await waitFor(() => expect(within(region).getAllByRole("link")).toHaveLength(4));
    const rows = within(region).getAllByRole("link");
    expect(rows.slice(0, 3).every((r) => !r.className.split(" ").includes("hidden"))).toBe(true);
    expect(rows[3].className.split(" ")).toContain("hidden");
    fireEvent.click(within(region).getByRole("button", { name: "Show 1 more" }));
    expect(within(region).getAllByRole("link")[3].className.split(" ")).not.toContain("hidden");
  });

  it("makes a brand-new shop look finished: zeros, an empty-state list and no broken numbers", async () => {
    renderDashboard();
    await waitFor(() => expect(card("Sales today").textContent).toContain("₦0"));
    expect(card("Sales today").textContent).toContain("No sales yet today");
    expect(await screen.findByText("Nothing needs you right now")).toBeTruthy();
    const paid = screen.getByRole("link", { name: /How customers paid/ });
    expect(paid.className.split(" ")).not.toContain("hidden");
    expect(within(paid).getByText("Fills in after your first sale")).toBeTruthy();
    expect(within(paid).getAllByRole("term").map((dt) => dt.textContent)).toEqual(["Cash", "Transfer", "Card", "On credit"]);
    expect(within(paid).getAllByRole("definition").map((dd) => dd.textContent)).toEqual(["₦0", "₦0", "₦0", "₦0"]);
    expect(within(paid).queryByText("Yesterday")).toBeNull();
    await waitFor(() => expect(card("Stock value").textContent).toContain("₦0"));
    expect(document.body.textContent).not.toMatch(/NaN|undefined|Infinity/);
  });

  it("shows yesterday's full day, sales and profit, before the first sale", async () => {
    sale("y1", "owner", "cash", 1000, local(2026, 12, 28, 10));
    line("ly1", "y1", "p-a", "Amoxil", 2, 500, 300);
    sale("y2", "owner", "transfer", 600, local(2026, 12, 28, 20));
    line("ly2", "y2", "p-b", "Panadol", 1, 600, 200);
    sale("old", "owner", "card", 5000, local(2026, 12, 27, 10));
    renderDashboard();
    await waitFor(() => expect(card("Sales today").textContent).toContain("Yesterday: ₦1,600"));
    await waitFor(() => expect(card("Profit today").textContent).toBe("Profit today₦0Yesterday: ₦800"));

    const paid = screen.getByRole("link", { name: /How customers paid yesterday/ });
    expect(paid.className.split(" ")).not.toContain("hidden");
    expect(within(paid).getByText("Yesterday")).toBeTruthy();
    expect(within(paid).getAllByRole("term").map((dt) => dt.textContent)).toEqual(["Cash", "Transfer"]);
    expect(within(paid).getAllByRole("definition").map((dd) => dd.textContent)).toEqual(["₦1,000", "₦600"]);
    expect(within(paid).getByRole("img").getAttribute("aria-label")).toBe("Yesterday: Cash 63%, Transfer 38%");
  });

  it("hides the decoration bars from screen readers and drops them once a figure reaches a million", async () => {
    product("big", "Big");
    batch("bb", "big", 1000, null, 2000, 3000);
    renderDashboard();
    await waitFor(() => expect(card("Stock value").textContent).toContain("₦2m"));
    expect(within(card("Stock value")).queryByTestId("card-decoration")).toBeNull();
    const salesBars = within(card("Sales today")).getByTestId("card-decoration");
    expect(salesBars.getAttribute("aria-hidden")).toBe("true");
  });

  it("gives a cashier only their own numbers, the store's parked sales and their own sales, and never loads store-wide reads", async () => {
    seedBusyShop();
    for (let i = 0; i < 4; i++) {
      sale(`u1-${i}`, "u1", "card", 100, local(2026, 12, 29, 11, i));
      line(`u1l-${i}`, `u1-${i}`, "p-ok", "Plaster", 1, 100, 50);
    }
    db.run(
      "INSERT INTO held_transactions (id, customer_name, items_json, total_amount, created_at, store_id, _deleted) VALUES ('h1', 'Walk-in', '[]', 3000, ?, ?, 0)",
      [local(2026, 12, 29, 14, 20), STORE],
    );
    state.user = { id: "u1", role: "sales_staff" };
    const { client } = renderDashboard();

    await waitFor(() => expect(card("Your sales today").textContent).toContain("₦1,400"));
    expect(card("Your sales today").textContent).toContain("5 sales · ₦500 refunded");
    expect(card("Cash taken").textContent).toContain("₦1,000");
    const todo = await screen.findByRole("region", { name: "To do" });
    await waitFor(() => expect(within(todo).getByText("1 parked sale")).toBeTruthy());
    expect(within(todo).getByRole("link").getAttribute("href")).toBe("/pos?action=held");

    const own = screen.getByRole("region", { name: "Your sales today" });
    await waitFor(() => expect(within(own).getAllByRole("listitem")).toHaveLength(5));
    expect(within(own).queryByText(/Vitamin C/)).toBeNull();
    expect(within(own).getByRole("link", { name: "See all 5" }).getAttribute("href")).toBe("/my-day");

    for (const hidden of ["Profit today", "Stock value", "Sales today", "Needs attention", "Activity slot", "Setup slot"]) {
      expect(screen.queryByText(hidden, { exact: true })).toBeNull();
    }
    expect(screen.queryByRole("navigation", { name: "Quick actions" })).toBeNull();
    expect(screen.getAllByRole("region", { name: "Daily close" }).length).toBeGreaterThan(0);

    const keys = readKeys(client);
    expect(keys.some((k) => k[0] === "stockBatchStats" || k[0] === "dashboardOverviewData" || k[0] === "oversoldAlerts" || k[0] === "stockAttention")).toBe(false);
    expect(keys.filter((k) => String(k[0]).startsWith("dailyClose")).every((k) => k[2] === "u1")).toBe(true);
  });

  it.each([
    ["store_owner", null, ["Scan", "Add stock", "Daily close", "Reorder", "Add expense", "Reports"], true],
    ["manager", null, ["Scan", "Add stock", "Daily close", "Reorder", "Add expense", "Reports"], true],
    ["auditor", null, ["Daily close", "Reports"], true],
    ["manager", ["view_reports", "process_sales"], ["Scan", "Daily close", "Reports"], false],
  ] as const)("gates quick actions and cost cards for %s with %j", async (role, permissions, actions, seesCost) => {
    state.user = { id: "someone", role };
    state.group = permissions ? { permissions: [...permissions], userId: "someone" } : null;
    renderDashboard();
    const nav = await screen.findByRole("navigation", { name: "Quick actions" });
    expect(within(nav).getAllByRole("link").map((a) => a.textContent)).toEqual(actions);
    await waitFor(() => expect(card("Sales today").textContent).toContain("₦0"));
    expect(screen.queryByText("Profit today", { exact: true }) !== null).toBe(seesCost);
    expect(screen.queryByText("Stock value", { exact: true }) !== null).toBe(seesCost);
    expect(screen.queryByText(/locked|upgrade/i)).toBeNull();
  });

  it("tucks Finish setting up under the tip on a desktop and puts it last, below Recent activity, on a phone", async () => {
    renderDashboard();
    const slot = (name: string) => document.querySelector(`[data-slot="${name}"]`) as HTMLElement;
    const order = (name: string) => Number(slot(name).className.match(/(?:^| )order-(\d)/)?.[1]);
    const rightColumn = (await screen.findByRole("navigation", { name: "Quick actions" })).parentElement;

    expect(within(slot("finish-setup")).getByText("Setup slot")).toBeTruthy();
    expect(slot("finish-setup").parentElement).toBe(rightColumn);
    expect(slot("tip").nextElementSibling).toBe(slot("branches-today"));
    expect(slot("branches-today").nextElementSibling).toBe(slot("finish-setup"));
    expect(order("tip")).toBeLessThan(order("branches-today"));
    expect(order("branches-today")).toBeLessThan(order("recent-activity"));
    expect(order("recent-activity")).toBeLessThan(order("finish-setup"));
    expect(slot("action-center")).toBeNull();
    expect(screen.queryByText("Action Center")).toBeNull();
  });

});

describe("dashboard page", () => {
  it("renders the layout straight away instead of a full-page spinner", async () => {
    const { default: DashboardPage } = await import("@/app/(dashboard)/dashboard/page");
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    render(
      <QueryClientProvider client={client}>
        <DashboardPage />
      </QueryClientProvider>,
    );
    expect(screen.queryByText("Loading...")).toBeNull();
    expect(screen.getByRole("region", { name: "Today" })).toBeTruthy();
    expect(document.querySelector(".animate-spin")).toBeNull();
    cleanup();
  });
});
