import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import React from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import initSqlJs, { type Database } from "sql.js";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));

vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({ storeProfile: { currency: "NGN" }, storeType: "pharmacy" }),
}));

let signedIn: { id: string; role: string } = { id: "owner", role: "store_owner" };
let group: { permissions: string[]; userId: string } | null = null;
vi.mock("@/lib/context/auth-context", () => ({
  useAuth: () => ({ user: signedIn, permissionGroup: group }),
}));

const local = (y: number, m: number, d: number, h: number, min = 0, s = 0) => new Date(y, m - 1, d, h, min, s).toISOString();
const NOW = new Date(2026, 11, 29, 15, 0, 0);

describe("useDashboardToday", () => {
  let db: Database;
  let core: typeof import("@/lib/db/core");
  let useDashboardToday: typeof import("@/lib/hooks/use-dashboard-today").useDashboardToday;
  let useDailyCloseData: typeof import("@/lib/hooks/use-daily-close-data").useDailyCloseData;

  beforeAll(async () => {
    core = await import("@/lib/db/core");
    ({ useDashboardToday } = await import("@/lib/hooks/use-dashboard-today"));
    ({ useDailyCloseData } = await import("@/lib/hooks/use-daily-close-data"));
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
    db.run("DELETE FROM sales; DELETE FROM sale_items; DELETE FROM returns; DELETE FROM return_items; DELETE FROM expenses;");
    core.setActiveStoreId("store-a");
    signedIn = { id: "owner", role: "store_owner" };
    group = null;
  });

  afterEach(() => vi.useRealTimers());

  const sale = (id: string, user: string, method: string, total: number, at: string, details: object | null = null, change = 0) =>
    db.run(
      `INSERT INTO sales (id, transaction_number, store_id, user_id, payment_method, payment_details, change_given, total_amount, subtotal, transaction_date, _deleted)
       VALUES (?, ?, 'store-a', ?, ?, ?, ?, ?, ?, ?, 0)`,
      [id, `TXN-${id}`, user, method, details ? JSON.stringify(details) : null, change, total, total, at],
    );
  const item = (id: string, saleId: string, product: string, qty: number, unit: number, cost: number | null) =>
    db.run(
      `INSERT INTO sale_items (id, sale_id, product_id, quantity, unit_price, cost_price, total_price, store_id, _deleted) VALUES (?, ?, ?, ?, ?, ?, ?, 'store-a', 0)`,
      [id, saleId, product, qty, unit, cost, qty * unit],
    );

  function seedBusyDay() {
    sale("m1", "u1", "cash", 100, local(2026, 12, 29, 0, 0, 0));
    item("i-m1", "m1", "p4", 1, 100, 50);
    sale("s1", "u1", "cash", 1000, local(2026, 12, 29, 9));
    item("i-s1", "s1", "p1", 2, 500, 300);
    sale("s2", "u2", "mixed", 2000, local(2026, 12, 29, 10), { splits: [{ method: "cash", amount: 1000 }, { method: "transfer", amount: 1500 }] }, 500);
    item("i-s2", "s2", "p2", 1, 2000, 1200);
    sale("s3", "u1", "cheque", 500, local(2026, 12, 29, 11));
    item("i-s3", "s3", "p3", 1, 500, null);
    db.run(`INSERT INTO returns (id, sale_id, user_id, total_refunded, created_at, store_id, _deleted) VALUES ('r1', 's1', 'owner', 500, ?, 'store-a', 0)`, [local(2026, 12, 29, 12)]);
    db.run(`INSERT INTO return_items (id, return_id, sale_item_id, product_id, quantity, unit_price, subtotal, store_id, _deleted) VALUES ('ri1', 'r1', 'i-s1', 'p1', 1, 500, 500, 'store-a', 0)`);
    db.run(`INSERT INTO expenses (id, user_id, category, amount, date, payment_method, store_id, _deleted) VALUES ('e1', 'u1', 'Fuel', 200, '2026-12-29', 'cash', 'store-a', 0), ('e2', 'owner', 'Rent', 900, '2026-12-29', 'cash', 'store-a', 0)`);

    sale("y1", "u2", "cash", 4000, local(2026, 12, 28, 10));
    sale("y2", "u1", "cash", 3000, local(2026, 12, 28, 14, 59, 59));
    sale("y3", "u1", "cash", 2000, local(2026, 12, 28, 15, 0, 30));
    sale("m2", "u1", "cash", 100, local(2026, 12, 28, 23, 59, 59));
  }

  function render(withDailyClose = true) {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    const wrapper = ({ children }: { children: React.ReactNode }) => React.createElement(QueryClientProvider, { client: queryClient }, children);
    const hook = renderHook(() => ({ today: useDashboardToday(), close: withDailyClose ? useDailyCloseData("2026-12-29", true) : null }), { wrapper });
    return { ...hook, queryClient };
  }

  const sumParts = (parts: Record<string, number>) => Object.values(parts).reduce((a, b) => a + b, 0);

  it("matches Daily close for today after a return and a split payment", async () => {
    seedBusyDay();
    const { result } = render();
    await waitFor(() => expect(result.current.today.sales.yesterdayTotal).toBeGreaterThan(0));
    await waitFor(() => expect(result.current.today.isLoaded && result.current.close?.returnsToday.length).toBe(1));
    const { today, close } = result.current;
    if (!close) throw new Error("Daily close hook did not render");

    expect(today.scope).toBe("store");
    expect(today.sales).toMatchObject({ gross: 3600, refunds: 500, afterRefunds: 3100, count: 4, average: 900 });
    expect(today.sales.refunds).toBe(close.aggregatedTotals.refunds);
    expect(today.sales.afterRefunds).toBe(close.aggregatedTotals.total);
    expect(today.payments).toEqual({ cash: 1600, transfer: 1500, card: 0, credit: 0, other: 500 });
    expect(sumParts(today.payments)).toBe(today.sales.gross);
    expect(today.profit).toMatchObject({ amount: 1050, margin: 1050 / (3600 - 500 - 500), uncostedProducts: 1 });
    expect(today.profit?.amount).toBe(close.totalProfit);
  });

  it("puts a heavy-refund day's profit over sales after refunds, leaving the profit amount as Daily close has it", async () => {
    sale("h1", "u1", "cash", 100_000, local(2026, 12, 29, 9));
    item("i-h1", "h1", "p1", 10, 10_000, 6_250);
    db.run(`INSERT INTO returns (id, sale_id, user_id, total_refunded, created_at, store_id, _deleted) VALUES ('rh', 'h1', 'owner', 20000, ?, 'store-a', 0)`, [local(2026, 12, 29, 10)]);
    db.run(`INSERT INTO return_items (id, return_id, sale_item_id, product_id, quantity, unit_price, subtotal, store_id, _deleted) VALUES ('rih', 'rh', 'i-h1', 'p1', 2, 10000, 20000, 'store-a', 0)`);
    const { result } = render();
    await waitFor(() => expect(result.current.today.isLoaded && result.current.close?.returnsToday.length).toBe(1));
    await waitFor(() => expect(result.current.today.sales.refunds).toBe(20_000));
    expect(result.current.today.profit).toMatchObject({ amount: 30_000, margin: 0.375 });
    expect(result.current.today.profit?.amount).toBe(result.current.close?.totalProfit);
  });

  it("moves to the new day when the page comes back after local midnight, with no sale or sync in between", async () => {
    vi.setSystemTime(new Date(2026, 11, 29, 23, 59, 0));
    sale("late", "u1", "cash", 1000, local(2026, 12, 29, 9));
    const { result } = render(false);
    await waitFor(() => expect(result.current.today.sales.gross).toBe(1000));
    vi.setSystemTime(new Date(2026, 11, 30, 0, 0, 30));
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await waitFor(() => expect(result.current.today.sales.yesterdayTotal).toBe(1000));
    expect(result.current.today.sales.gross).toBe(0);
  });

  it("compares with yesterday up to this minute and keeps the whole of yesterday for the empty morning", async () => {
    seedBusyDay();
    const { result } = render();
    await waitFor(() => expect(result.current.today.sales.yesterdayTotal).toBe(9100));
    expect(result.current.today.sales.yesterdaySoFar).toBe(7000);
    expect(result.current.today.sales.vsYesterday).toBe(3600 - 7000);
  });

  it("returns zeros, not NaN, for a shop with no sales", async () => {
    const { result } = render();
    await waitFor(() => expect(result.current.today.isLoaded).toBe(true));
    const { sales, payments, profit } = result.current.today;
    expect(sales).toEqual({ gross: 0, refunds: 0, afterRefunds: 0, count: 0, average: 0, yesterdaySoFar: 0, yesterdayTotal: 0, vsYesterday: 0 });
    expect(sumParts(payments)).toBe(0);
    expect(profit).toEqual({ amount: 0, margin: null, uncostedProducts: 0, yesterday: null });
  });

  it("gives sales staff only their own sales and never runs a store-wide read", async () => {
    seedBusyDay();
    signedIn = { id: "u1", role: "sales_staff" };
    const { result, queryClient } = render(false);
    await waitFor(() => expect(result.current.today.sales.yesterdayTotal).toBe(5100));
    await waitFor(() => expect(result.current.today.cash.paidOut).toBe(200));
    const { today } = result.current;

    expect(today.scope).toBe("own");
    expect(today.sales).toMatchObject({ gross: 1600, refunds: 500, count: 3, yesterdaySoFar: 3000 });
    expect(today.payments).toEqual({ cash: 1100, transfer: 0, card: 0, credit: 0, other: 500 });
    expect(today.profit).toBeNull();
    expect(today.cash).toEqual({ expected: 1100 - 500 - 200, paidOut: 200 });

    const reads = queryClient.getQueryCache().findAll().filter((q) => q.state.dataUpdateCount > 0).map((q) => q.queryKey);
    const salesReads = reads.filter((key) => String(key[0]).startsWith("dailyClose"));
    expect(salesReads.map((key) => key[0]).sort()).toEqual(["dailyCloseCashExpenses", "dailyCloseData", "dailyCloseData", "dailyCloseData"]);
    for (const key of salesReads) expect(key[2]).toBe("u1");
    expect(salesReads.some((key) => key[3] === "items")).toBe(false);
  });

  it("counts spot-sourced stock bought from the drawer as paid out, the same deductions Cash expected makes", async () => {
    sale("c1", "u1", "cash", 3000, local(2026, 12, 29, 9), { spot_sourcing: [{ payment_source: "cash_drawer", unit_cost: 400, quantity: 2 }] }, 500);
    sale("c2", "u1", "cash", 1000, local(2026, 12, 29, 10), { spot_sourcing: [{ payment_source: "own_pocket", unit_cost: 900, quantity: 1 }] });
    db.run(`INSERT INTO expenses (id, user_id, category, amount, date, payment_method, store_id, _deleted) VALUES ('e3', 'u1', 'Fuel', 300, '2026-12-29', 'cash', 'store-a', 0)`);
    const { result } = render();
    await waitFor(() => expect(result.current.today.cash.paidOut).toBe(1100));
    await waitFor(() => expect(result.current.close?.netCashBreakdown.lines).toHaveLength(5));
    const { today, close } = result.current;
    if (!close) throw new Error("Daily close hook did not render");
    const lines = new Map(close.netCashBreakdown.lines.map((l) => [l.label, l.amount]));
    const line = (label: string) => lines.get(label) ?? NaN;

    expect(today.cash.paidOut).toBe(0 - (line("Cash expenses paid out") + line("Spot-sourced stock purchased")));
    const received = line("Cash received from customers");
    const change = 0 - line("Change given back in cash");
    const refunds = 0 - line("Cash refunded on returns");
    expect([received, change, refunds]).toEqual([4500, 500, 0]);
    expect(today.cash.expected).toBe(received - change - refunds - today.cash.paidOut);
    expect(today.cash.expected).toBe(close.netCashExpected);
  });

  function seedYesterdayOnly() {
    sale("y1", "u2", "cash", 4000, local(2026, 12, 28, 10));
    item("i-y1", "y1", "p1", 2, 2000, 1500);
    sale("y2", "u1", "cash", 3000, local(2026, 12, 28, 16));
    item("i-y2", "y2", "p2", 1, 3000, 2000);
    db.run(`INSERT INTO returns (id, sale_id, user_id, total_refunded, created_at, store_id, _deleted) VALUES ('r-y', 'y1', 'owner', 2000, ?, 'store-a', 0)`, [local(2026, 12, 28, 17)]);
    db.run(`INSERT INTO return_items (id, return_id, sale_item_id, product_id, quantity, unit_price, subtotal, store_id, _deleted) VALUES ('ri-y', 'r-y', 'i-y1', 'p1', 1, 2000, 2000, 'store-a', 0)`);
  }

  it("gives the whole of yesterday's profit by Daily close's own rule for the empty morning", async () => {
    seedYesterdayOnly();
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    const wrapper = ({ children }: { children: React.ReactNode }) => React.createElement(QueryClientProvider, { client: queryClient }, children);
    const { result } = renderHook(() => ({ today: useDashboardToday(), yesterday: useDailyCloseData("2026-12-28", true) }), { wrapper });
    await waitFor(() => expect(result.current.today.profit?.yesterday).not.toBeNull());
    await waitFor(() => expect(result.current.yesterday.returnsToday.length).toBe(1));

    expect(result.current.today.sales.count).toBe(0);
    expect(result.current.today.profit?.yesterday).toBe(7000 - 2000 - 3000 - 2000 + 1500);
    expect(result.current.today.profit?.yesterday).toBe(result.current.yesterday.totalProfit);
  });

  it("reads the whole of yesterday once for an owner, and its split and total match that one read", async () => {
    seedYesterdayOnly();
    const { result, queryClient } = render(false);
    await waitFor(() => expect(result.current.today.yesterdayPayments).not.toBeNull());
    await waitFor(() => expect(result.current.today.profit?.yesterday).not.toBeNull());
    const wholeDayReads = queryClient.getQueryCache().findAll({ queryKey: ["dailyCloseData", "2026-12-28"] })
      .filter((q) => q.state.dataUpdateCount > 0 && q.queryKey[4] === "day");
    expect(wholeDayReads.map((q) => q.queryKey[3])).toEqual(["items"]);
    expect(result.current.today.sales.yesterdayTotal).toBe(7000);
    expect(result.current.today.yesterdayPayments).toEqual({ cash: 7000, card: 0, transfer: 0, credit: 0, other: 0 });
  });

  it("reads no items for yesterday without view_financial_reports", async () => {
    seedYesterdayOnly();
    signedIn = { id: "m1", role: "manager" };
    group = { permissions: ["view_reports"], userId: "m1" };
    const { result, queryClient } = render(false);
    await waitFor(() => expect(result.current.today.sales.yesterdayTotal).toBe(7000));
    expect(result.current.today.scope).toBe("store");
    expect(result.current.today.profit).toBeNull();
    const reads = queryClient.getQueryCache().findAll().filter((q) => q.state.dataUpdateCount > 0).map((q) => q.queryKey);
    expect(reads.some((key) => String(key[0]).startsWith("dailyClose") && key[3] === "items")).toBe(false);
  });
});
