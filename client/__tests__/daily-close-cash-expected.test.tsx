import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import React from "react";
import { cleanup, render, renderHook, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import initSqlJs, { type Database } from "sql.js";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));
vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({ storeProfile: { name: "Pikalocal Store", currency: "NGN" }, storeType: "pharmacy" }),
}));
vi.mock("@/lib/context/auth-context", () => ({
  useAuth: () => ({ user: { id: "u1", role: "store_owner", first_name: "Store1", last_name: "Owner" }, permissionGroup: null }),
}));
vi.mock("@/lib/hooks/use-report-freshness", () => ({ useReportFreshness: () => null }));
vi.mock("@/components/reports/daily-close/daily-close-sync-note", () => ({ DailyCloseSyncNote: () => null }));
vi.mock("@/components/pos/transaction-details-dialog", () => ({ TransactionDetailsDialog: () => null }));
vi.mock("@react-pdf/renderer", () => {
  const box = ({ children }: { children?: React.ReactNode }) => React.createElement("div", null, children);
  return { Document: box, Page: box, View: box, Text: ({ children }: { children?: React.ReactNode }) => React.createElement("span", null, children), StyleSheet: { create: (s: unknown) => s } };
});

const DAY = "2026-12-15";
const at = (hour: number) => new Date(2026, 11, 15, hour).toISOString();

describe("Cash expected in tills reads the same and adds up everywhere", () => {
  let db: Database;
  let core: typeof import("@/lib/db/core");
  let useDailyCloseData: typeof import("@/lib/hooks/use-daily-close-data").useDailyCloseData;
  let csvBlobs: Blob[];

  beforeAll(async () => {
    core = await import("@/lib/db/core");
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
    vi.setSystemTime(new Date(2026, 11, 15, 18));
    db.run("DELETE FROM sales; DELETE FROM sale_items; DELETE FROM returns; DELETE FROM return_items; DELETE FROM expenses; DELETE FROM payment_accounts;");
    core.setActiveStoreId("store-a");
    csvBlobs = [];
    URL.createObjectURL = vi.fn((blob: Blob) => {
      csvBlobs.push(blob);
      return "blob:csv";
    });
    URL.revokeObjectURL = vi.fn();
    const sale = (id: string, method: string, details: object | null, change: number, hour: number) =>
      db.run(
        `INSERT INTO sales (id, transaction_number, store_id, user_id, payment_method, payment_details, change_given, total_amount, subtotal, transaction_date, _deleted)
         VALUES (?, ?, 'store-a', 'u1', ?, ?, ?, 1000, 1000, ?, 0)`,
        [id, `TXN-${id}`, method, details ? JSON.stringify(details) : null, change, at(hour)],
      );
    sale("s1", "cash", null, 200, 9);
    sale("s2", "mixed", { splits: [{ method: "cash", amount: 100 }, { method: "transfer", amount: 1100 }] }, 200, 10);
    db.run(`INSERT INTO returns (id, sale_id, user_id, total_refunded, created_at, store_id, _deleted) VALUES ('r1', 's1', 'u1', 500, ?, 'store-a', 0)`, [at(11)]);
    db.run(`INSERT INTO expenses (id, user_id, category, amount, date, payment_method, store_id, _deleted) VALUES ('e1', 'u1', 'Fuel', 100, ?, 'cash', 'store-a', 0)`, [DAY]);
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  const wrapperFor = () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    const Wrapper = ({ children }: { children: React.ReactNode }) => React.createElement(QueryClientProvider, { client: queryClient }, children);
    return Wrapper;
  };

  async function loadViews() {
    const { result } = renderHook(() => ({ store: useDailyCloseData(DAY, true), mine: useDailyCloseData(DAY, false, "u1") }), { wrapper: wrapperFor() });
    await waitFor(() => expect(result.current.store.returnsToday.length + result.current.mine.returnsToday.length).toBe(2));
    await waitFor(() => expect(result.current.store.cashExpenses + result.current.mine.cashExpenses).toBe(200));
    return result.current;
  }

  it("takes all change, cash refunds and cash paid out off the cash received, with lines that add up", async () => {
    const { store } = await loadViews();
    expect(store.netCashBreakdown.lines.map((l) => [l.label, l.amount])).toEqual([
      ["Cash received from customers", 1300],
      ["Change given back in cash", -400],
      ["Cash refunded on returns", -500],
      ["Cash expenses paid out", -100],
    ]);
    expect(store.netCashExpected).toBe(300);
  });

  it("gives My day the same cash figure as Daily close for the same sales", async () => {
    const { store, mine } = await loadViews();
    expect(mine.netCashBreakdown).toEqual(store.netCashBreakdown);
    expect(mine.netCashExpected).toBe(store.netCashExpected);
  });

  it("prints the same cash expected on screen, in the CSV and in the PDF, and each export's cash lines add up", async () => {
    const { store } = await loadViews();

    store.exportToCSV();
    const csvLines = (await csvBlobs[0].text()).split("\n");
    const cashStart = csvLines.indexOf("Cash expected in tills");
    const cashRows = csvLines.slice(cashStart + 1).filter((l) => /^[^,]+,-?\d/.test(l)).slice(0, 5).map((l) => Number(l.split(",")[1]));
    expect(cashRows.slice(0, 4).reduce((a, b) => a + b, 0)).toBe(cashRows[4]);
    expect(cashRows[4]).toBe(300);

    const { DailyClosePdf } = await import("@/components/reports/daily-close/daily-close-pdf");
    const pdf = render(
      <DailyClosePdf storeName="Pikalocal Store" reportDate={DAY} currencyCode="NGN" aggregatedTotals={store.aggregatedTotals} netCashBreakdown={store.netCashBreakdown} showProfit={false} totalProfit={null} profitAfterExpenses={null} topSellingMeds={[]} generatedAt="15/12/2026 06:00 PM" />,
    );
    const pdfText = pdf.container.textContent ?? "";
    expect(pdfText).toContain("Cash received from customersNGN 1,300Change given back in cash-NGN 400Cash refunded on returns-NGN 500Cash expenses paid out-NGN 100Cash expected in tillsNGN 300");
    expect(pdfText).toContain("Total sales (before refunds)NGN 2,000Refunds-NGN 500Sales after refundsNGN 1,500");
    expect(pdfText).toContain("Method totals are before refunds; refunds are listed separately.");
    pdf.unmount();

    const { DayPage } = await import("@/components/reports/daily-close/day-page");
    render(<DayPage day={DAY} today={DAY} onDayChange={() => {}} onBack={() => {}} />, { wrapper: wrapperFor() });
    expect(await screen.findByRole("button", { name: /^Cash expected in tills ₦300,/ })).toBeTruthy();
  });
});
