import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import React from "react";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import initSqlJs, { type Database } from "sql.js";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));

vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({ storeProfile: { currency: "NGN" }, storeType: "pharmacy" }),
}));

vi.mock("@/lib/context/auth-context", () => ({
  useAuth: () => ({ user: { id: "owner", role: "store_owner" }, permissionGroup: null }),
}));

const DAY = "2026-12-15";
const METHODS = ["cash", "card", "transfer", "credit", "other"] as const;

describe("Daily close's export totals, its on-screen payment cards and the dashboard", () => {
  let db: Database;
  let core: typeof import("@/lib/db/core");
  let useDailyCloseData: typeof import("@/lib/hooks/use-daily-close-data").useDailyCloseData;
  let useDashboardToday: typeof import("@/lib/hooks/use-dashboard-today").useDashboardToday;
  let daySalesTotals: typeof import("@/lib/utils/sale-payment-parts").daySalesTotals;
  let csvBlobs: Blob[];

  beforeAll(async () => {
    core = await import("@/lib/db/core");
    ({ useDailyCloseData } = await import("@/lib/hooks/use-daily-close-data"));
    ({ useDashboardToday } = await import("@/lib/hooks/use-dashboard-today"));
    ({ daySalesTotals } = await import("@/lib/utils/sale-payment-parts"));
    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    core.__setDatabaseForTesting(db);
  });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 15, 18, 0, 0));
    db.run("DELETE FROM sales; DELETE FROM sale_items; DELETE FROM returns; DELETE FROM return_items; DELETE FROM payment_accounts;");
    core.setActiveStoreId(null);
    csvBlobs = [];
    URL.createObjectURL = vi.fn((blob: Blob) => {
      csvBlobs.push(blob);
      return "blob:csv";
    });
    URL.revokeObjectURL = vi.fn();
  });

  afterEach(() => vi.useRealTimers());

  const sale = (id: string, method: string, total: number, splits: object[] | null, change: number, accountId?: string) =>
    db.run(
      `INSERT INTO sales (id, transaction_number, subtotal, total_amount, payment_method, payment_details, change_given, transaction_date)
       VALUES (?, ?, ?, ?, ?, ?, ?, '2026-12-15T10:00:00.000Z')`,
      [id, `TXN-${id}`, total, total, method, splits || accountId ? JSON.stringify({ splits: splits ?? undefined, accountId }) : null, change],
    );
  const mixedSale = (id: string, splits: object[], change: number) => sale(id, "mixed", 1000, splits, change);
  const refund = (id: string, saleId: string, amount: number) =>
    db.run(`INSERT INTO returns (id, sale_id, user_id, total_refunded, created_at) VALUES (?, ?, 'owner', ?, '2026-12-15T12:00:00.000Z')`, [id, saleId, amount]);

  async function allViews() {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    const wrapper = ({ children }: { children: React.ReactNode }) => React.createElement(QueryClientProvider, { client: queryClient }, children);
    const { result } = renderHook(() => ({ close: useDailyCloseData(DAY, false), dashboard: useDashboardToday() }), { wrapper });
    await waitFor(() => expect(result.current.close.isLoaded && result.current.dashboard.isLoaded).toBe(true));
    await waitFor(() => expect(result.current.close.returnsToday.length).toBe(Number(db.exec("SELECT COUNT(*) FROM returns")[0].values[0][0])));
    const { close, dashboard } = result.current;
    const pick = (source: Record<(typeof METHODS)[number], number>) => Object.fromEntries(METHODS.map((m) => [m, source[m]]));
    close.exportToCSV();
    const csv = await csvBlobs[0].text();
    const csvRow = (label: string) => Number(csv.split("\n").filter((line) => line.startsWith(`${label},`)).pop()?.split(",")[1]);
    return {
      close,
      exported: pick(close.aggregatedTotals),
      onScreen: pick(daySalesTotals(close.salesToday).byMethod),
      dashboard: pick(dashboard.payments),
      csv: { cash: csvRow("Cash"), card: csvRow("POS / Card"), transfer: csvRow("Transfer"), credit: csvRow("On credit") },
      csvRow,
      csvText: csv,
    };
  }

  const expectAllAgree = (views: Awaited<ReturnType<typeof allViews>>) => {
    expect(views.exported).toEqual(views.onScreen);
    expect(views.dashboard).toEqual(views.onScreen);
    expect(views.csv).toEqual({ cash: views.onScreen.cash, card: views.onScreen.card, transfer: views.onScreen.transfer, credit: views.onScreen.credit });
  };

  it("agree on an ordinary split with change given from the cash", async () => {
    mixedSale("s1", [{ method: "cash", amount: 700 }, { method: "transfer", amount: 500 }], 200);
    const views = await allViews();
    expect(views.onScreen).toEqual({ cash: 500, card: 0, transfer: 500, credit: 0, other: 0 });
    expectAllAgree(views);
    expect(views.close.netCashExpected).toBe(500);
  });

  it("A-568/DEC-072: agree when the change is more than the cash part of a split, and take the whole change out of the drawer", async () => {
    mixedSale("s1", [{ method: "cash", amount: 100 }, { method: "transfer", amount: 1100 }], 200);
    const views = await allViews();
    expect(views.onScreen).toEqual({ cash: 0, card: 0, transfer: 1000, credit: 0, other: 0 });
    expectAllAgree(views);
    expect(views.close.netCashExpected).toBe(-100);
    expect(views.csvRow("Cash received from customers")).toBe(100);
    expect(views.csvRow("Change given back in cash")).toBe(-200);
    expect(views.csvRow("Cash expected in tills")).toBe(-100);
  });

  it("DEC-072: take cash change for a transfer-only overpayment out of the drawer", async () => {
    mixedSale("s1", [{ method: "transfer", amount: 1200 }], 200);
    sale("s2", "transfer", 500, null, 50);
    sale("s3", "cash", 300, null, 200);
    const views = await allViews();
    expect(views.onScreen).toEqual({ cash: 300, card: 0, transfer: 1500, credit: 0, other: 0 });
    expectAllAgree(views);
    expect(views.close.netCashBreakdown.lines.slice(0, 2).map((l) => l.amount)).toEqual([500, -450]);
    expect(views.close.netCashExpected).toBe(300 - 200 - 50);
  });

  it("A-568: agree on a split recorded with the legacy mobile method and count it as transfer", async () => {
    mixedSale("s1", [{ method: "cash", amount: 500 }, { method: "mobile", amount: 500 }], 0);
    sale("s2", "mobile", 300, null, 0);
    const views = await allViews();
    expect(views.onScreen).toEqual({ cash: 500, card: 0, transfer: 800, credit: 0, other: 0 });
    expectAllAgree(views);
    expect(views.csvText).not.toContain("Other (uncategorized)");
  });

  it("A-568: keep the method totals gross on a refund day while the drawer and sales after refunds net it", async () => {
    mixedSale("s1", [{ method: "cash", amount: 600 }, { method: "card", amount: 400 }], 0);
    sale("s2", "cash", 2000, null, 0);
    refund("r1", "s1", 500);
    refund("r2", "s2", 1000);
    const views = await allViews();
    expect(views.onScreen).toEqual({ cash: 2600, card: 400, transfer: 0, credit: 0, other: 0 });
    expectAllAgree(views);
    expect(Object.values(views.exported).reduce((a, b) => a + b, 0)).toBe(3000);
    expect(views.close.aggregatedTotals.refunds).toBe(1500);
    expect(views.close.aggregatedTotals.total).toBe(1500);
    expect(views.close.netCashExpected).toBe(2600 - 300 - 1000);
    expect(views.csvRow("Cash refunded on returns")).toBe(-1300);
    expect(views.csvRow("Cash expected in tills")).toBe(1300);
    expect(views.csvRow("Total sales (before refunds)") + views.csvRow("Refunds")).toBe(views.csvRow("Sales after refunds"));
    expect(views.csvText).toContain("Method totals are before refunds; refunds are listed separately.");
  });

  it("scales a split's card and transfer account lines to the sale total, so they add up to their method", async () => {
    db.run("INSERT INTO payment_accounts (id, name, account_type) VALUES ('acc-t', 'Moniepoint', 'transfer'), ('acc-c', 'POS 1', 'card')");
    mixedSale("s1", [{ method: "cash", amount: 100 }, { method: "transfer", amount: 1100, accountId: "acc-t" }], 200);
    sale("s2", "card", 400, null, 0, "acc-c");
    const views = await allViews();
    const { cardAccounts, transferAccounts } = views.close.aggregatedTotals;
    expect(Object.values(transferAccounts)).toEqual([{ name: "Moniepoint", total: 1000 }]);
    expect(Object.values(cardAccounts)).toEqual([{ name: "POS 1", total: 400 }]);
    expect(views.csvRow("  - Moniepoint")).toBe(1000);
  });

  it("rounds a third-and-two-thirds split to kobo that still add up to the sale, the same on screen, in the CSV and on the dashboard", async () => {
    mixedSale("s1", [{ method: "cash", amount: 1 }, { method: "card", amount: 2 }], 0);
    refund("r1", "s1", 100.1);
    refund("r2", "s1", 100.2);
    const views = await allViews();
    expect(views.onScreen).toEqual({ cash: 333.33, card: 666.67, transfer: 0, credit: 0, other: 0 });
    expect(views.onScreen.cash + views.onScreen.card).toBe(1000);
    expectAllAgree(views);
    const moneyCells = views.csvText.split("\n").map((line) => line.split(",")[1]).filter((cell) => /^-?\d/.test(cell ?? "") && !cell.includes("/"));
    expect(moneyCells.length).toBeGreaterThan(5);
    expect(moneyCells.filter((cell) => !/^-?\d+(\.\d{1,2})?$/.test(cell))).toEqual([]);
    expect(views.csvRow("Total sales (before refunds)")).toBe(1000);
  });
});
