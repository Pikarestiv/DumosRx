import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import React from "react";
import { act, render, screen, waitFor, within, cleanup } from "@testing-library/react";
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
}));

vi.mock("@/lib/context/auth-context", () => ({
  useAuth: () => ({ user: state.user, permissionGroup: state.group, isAuthenticated: true }),
}));
vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({ storeProfile: state.profile, storeType: "pharmacy", t: (s: string) => s }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/api/client", () => ({ apiClient: { getOnlineOrders: vi.fn() } }));

const STORE = "store-a";
const NOW = new Date(2026, 11, 29, 15, 0, 0);

describe("Needs attention supplier payments and the low stock footnote", () => {
  let db: Database;
  let DashboardNeedsAttention: typeof import("@/components/dashboard/dashboard-needs-attention").DashboardNeedsAttention;
  let getPurchaseOrders: typeof import("@/lib/db/procurement").getPurchaseOrders;
  let matchesPurchaseOrderTab: typeof import("@/lib/hooks/use-purchase-orders").matchesPurchaseOrderTab;
  let outstandingAmount: typeof import("@/lib/utils/payables").outstandingAmount;

  beforeAll(async () => {
    const core = await import("@/lib/db/core");
    ({ DashboardNeedsAttention } = await import("@/components/dashboard/dashboard-needs-attention"));
    ({ getPurchaseOrders } = await import("@/lib/db/procurement"));
    ({ matchesPurchaseOrderTab } = await import("@/lib/hooks/use-purchase-orders"));
    ({ outstandingAmount } = await import("@/lib/utils/payables"));
    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    const { runSchemaMigrations, makeSqlJsAdapter } = await import("@/lib/db/schema-migrations");
    await runSchemaMigrations(makeSqlJsAdapter(db));
    core.__setDatabaseForTesting(db);
    core.setActiveStoreId(STORE);
  }, 30000);

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    db.run("DELETE FROM products; DELETE FROM stock_batches; DELETE FROM sales; DELETE FROM sale_items; DELETE FROM purchase_orders;");
    state.user = { id: "owner", role: "store_owner" };
    state.group = null;
    state.profile = { id: STORE, currency: "NGN", subscription_tier: "pro", expiry_warning_days: 90, uppercase_display_enabled: 0, online_store_enabled: 0 };
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  const order = (id: string, due: string | null, total: number, opts: { paid?: number; payment?: string; status?: string; by?: string; store?: string; deleted?: number } = {}) =>
    db.run(
      "INSERT INTO purchase_orders (id, ordered_by, status, payment_status, amount_paid, due_date, total_amount, store_id, created_at, _deleted) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '2026-12-01T10:00:00Z', ?)",
      [id, opts.by ?? "owner", opts.status ?? "received", opts.payment ?? "unpaid", opts.paid ?? 0, due, total, opts.store ?? STORE, opts.deleted ?? 0],
    );

  function seedOrders() {
    order("late-1", "2026-12-20", 120000);
    order("late-2", "2026-12-25", 50000, { paid: 20000, payment: "partial", status: "sent" });
    order("soon", "2027-01-01", 30000, { status: "partially_received" });
    order("today", "2026-12-29", 5000);
    order("later", "2027-01-10", 9000);
    order("paid", "2026-12-20", 7000, { payment: "paid", paid: 7000 });
    order("draft", "2026-12-20", 7000, { status: "draft" });
    order("cancelled", "2026-12-20", 7000, { status: "cancelled" });
    order("deleted", "2026-12-20", 7000, { deleted: 1 });
    order("elsewhere", "2026-12-20", 7000, { store: "store-b" });
    order("no-due", null, 7000);
  }

  function renderPanel(scope: "store" | "own" = "store") {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    render(
      <QueryClientProvider client={client}>
        <DashboardNeedsAttention scope={scope} />
      </QueryClientProvider>,
    );
    return client;
  }

  const rowFor = async (title: string) => (await screen.findByText(title)).closest("a") as HTMLElement;

  async function procurementList(tab: string, viewerId?: string) {
    const { data } = await getPurchaseOrders(viewerId);
    return data.filter((po) => matchesPurchaseOrderTab(po, tab, "2026-12-29"));
  }

  it("moves a payment due today to overdue once local midnight passes, with no sync in between", async () => {
    vi.setSystemTime(new Date(2026, 11, 29, 23, 59, 0));
    order("today", "2026-12-29", 5000);
    renderPanel();
    await rowFor("1 supplier payment due within 3 days");
    vi.setSystemTime(new Date(2026, 11, 30, 0, 0, 30));
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(await rowFor("1 supplier payment overdue")).toBeTruthy();
  });

  it("counts overdue and due-soon supplier payments exactly as the procurement lists they open", async () => {
    seedOrders();
    renderPanel();

    const overdue = await rowFor("2 supplier payments overdue");
    expect(overdue.getAttribute("href")).toBe("/procurement?status=overdue");
    expect(within(overdue).getByText("₦150,000 outstanding past its due date.")).toBeTruthy();
    const dueSoon = await rowFor("2 supplier payments due within 3 days");
    expect(dueSoon.getAttribute("href")).toBe("/procurement?status=due-soon");
    expect(within(dueSoon).getByText("₦35,000 outstanding.")).toBeTruthy();

    const lateList = await procurementList("overdue");
    const soonList = await procurementList("due-soon");
    expect(lateList.map((po) => po.id).sort()).toEqual(["late-1", "late-2"]);
    expect(soonList.map((po) => po.id).sort()).toEqual(["soon", "today"]);
    expect(lateList.reduce((sum, po) => sum + outstandingAmount(po), 0)).toBe(150000);
    expect(soonList.reduce((sum, po) => sum + outstandingAmount(po), 0)).toBe(35000);
  });

  it("ranks overdue payments right after expired stock and due-soon payments after out of stock", async () => {
    seedOrders();
    db.run("INSERT INTO products (id, name, reorder_level, store_id, _deleted) VALUES ('p-exp', 'Amoxil', 0, ?, 0), ('p-out', 'Panadol', 10, ?, 0)", [STORE, STORE]);
    db.run("INSERT INTO stock_batches (id, product_id, quantity, expiry_date, is_active, store_id, _deleted) VALUES ('b-exp', 'p-exp', 4, '2026-12-01', 1, ?, 0), ('b-out', 'p-out', 0, NULL, 1, ?, 0)", [STORE, STORE]);
    db.run("INSERT INTO sales (id, transaction_number, subtotal, total_amount, store_id, created_at, _deleted) VALUES ('s1', 'T1', 1, 1, ?, '2026-12-20T10:00:00Z', 0)", [STORE]);
    db.run("INSERT INTO sale_items (id, sale_id, product_id, quantity, unit_price, total_price) VALUES ('si1', 's1', 'p-out', 1, 1, 1)");
    renderPanel();

    const region = await screen.findByRole("region", { name: "Needs attention" });
    await waitFor(() => expect(within(region).getAllByRole("link")).toHaveLength(4));
    expect(within(region).getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual([
      "/inventory/catalog?status=expired",
      "/procurement?status=overdue",
      "/inventory/catalog?status=sold_out_of_stock",
      "/procurement?status=due-soon",
    ]);
  });

  it("counts only their own orders for someone the procurement page also limits to their own", async () => {
    order("mine", "2026-12-20", 4000, { by: "stock1" });
    order("theirs", "2026-12-20", 6000, { by: "owner" });
    state.user = { id: "stock1", role: "manager" };
    state.group = { permissions: ["manage_products"], userId: "stock1" };
    renderPanel();

    const row = await rowFor("1 supplier payment overdue");
    expect(within(row).getByText("₦4,000 outstanding past its due date.")).toBeTruthy();
    expect((await procurementList("overdue", "stock1")).map((po) => po.id)).toEqual(["mine"]);
  });

  it("never reads supplier payments for sales staff, nor on a plan without procurement", async () => {
    seedOrders();
    state.user = { id: "cashier", role: "sales_staff" };
    const payablesReads = (client: QueryClient) =>
      client.getQueryCache().findAll({ queryKey: ["payables_due_summary"] }).filter((q) => q.state.dataUpdateCount > 0 || q.state.fetchStatus === "fetching");

    const cashierClient = renderPanel("store");
    expect(await screen.findByText("Nothing needs you right now")).toBeTruthy();
    expect(payablesReads(cashierClient)).toEqual([]);
    cleanup();

    state.user = { id: "owner", role: "store_owner" };
    state.profile = { ...state.profile, subscription_tier: "free" };
    const freeClient = renderPanel("store");
    expect(await screen.findByText("Nothing needs you right now")).toBeTruthy();
    expect(payablesReads(freeClient)).toEqual([]);
  });

  const product = (id: string, name: string, onHand: number, opts: { sold?: boolean; tracked?: boolean } = {}) => {
    db.run("INSERT INTO products (id, name, reorder_level, track_stock, store_id, _deleted) VALUES (?, ?, 10, ?, ?, 0)", [id, name, opts.tracked === false ? 0 : 1, STORE]);
    db.run("INSERT INTO stock_batches (id, product_id, quantity, is_active, store_id, _deleted) VALUES (?, ?, ?, 1, ?, 0)", [`b-${id}`, id, onHand, STORE]);
    if (!opts.sold) return;
    db.run("INSERT INTO sales (id, transaction_number, subtotal, total_amount, store_id, created_at, _deleted) VALUES (?, ?, 1, 1, ?, '2026-12-20T10:00:00Z', 0)", [`s-${id}`, `T-${id}`, STORE]);
    db.run("INSERT INTO sale_items (id, sale_id, product_id, quantity, unit_price, total_price) VALUES (?, ?, ?, 1, 1, 1)", [`si-${id}`, `s-${id}`, id]);
  };

  it("adds how many more items are low but unsold to the low stock row, and keeps the row to sold items", async () => {
    product("p-sold", "Vitamin C", 3, { sold: true });
    product("p-quiet-1", "Zinc", 2);
    product("p-quiet-2", "Iron", 10);
    product("p-untracked", "Water", 2, { tracked: false });
    renderPanel();

    const row = await rowFor("1 item you sell often is running low");
    expect(row.getAttribute("href")).toBe("/inventory/catalog?status=sold_low_stock");
    expect(within(row).getByText("Vitamin C. Plus 2 more below reorder level not sold in 30 days.")).toBeTruthy();
    cleanup();

    db.run("DELETE FROM sales; DELETE FROM sale_items;");
    renderPanel();
    expect(await screen.findByText("Nothing needs you right now")).toBeTruthy();
    expect(screen.queryByText(/running low|below reorder level/)).toBeNull();
  });

  it("lists over-stocked items last and opens the matching catalog filter", async () => {
    product("p-over", "Amoxil", 80);
    product("p-no-max", "Zinc", 500);
    product("p-low", "Vitamin C", 3, { sold: true });
    db.run("UPDATE products SET max_stock_level = 50 WHERE id IN ('p-over', 'p-low')");
    renderPanel();

    const row = await rowFor("1 item is above its maximum stock");
    expect(row.getAttribute("href")).toBe("/inventory/catalog?status=over_stock");
    expect(within(row).getByText("Amoxil.")).toBeTruthy();
    const links = within(screen.getByRole("region", { name: "Needs attention" })).getAllByRole("link");
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["/inventory/catalog?status=sold_low_stock", "/inventory/catalog?status=over_stock"]);
  });
});
