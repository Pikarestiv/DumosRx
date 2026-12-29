import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import React from "react";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import initSqlJs, { type Database } from "sql.js";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));

vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({ storeProfile: { currency: "NGN" } }),
}));

// Regression: a refund of a mixed-payment sale unconditionally deducted the full refunded amount from daily close's cash t…
// Rationale: docs/CLIENT_COMMENTS.md#block-__tests__-daily-close-mixed-refund-attribution-test-ts-L16
describe("useDailyCloseData mixed-payment refund attribution", () => {
  let db: Database;
  let core: typeof import("@/lib/db/core");
  let useDailyCloseData: typeof import("@/lib/hooks/use-daily-close-data").useDailyCloseData;

  const reportDate = "2026-09-18";

  beforeAll(async () => {
    core = await import("@/lib/db/core");
    useDailyCloseData = (await import("@/lib/hooks/use-daily-close-data"))
      .useDailyCloseData;
    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const SQL = await initSqlJs({
      locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm"),
    });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    core.__setDatabaseForTesting(db);
  });

  beforeEach(() => {
    db.run(
      `DELETE FROM sales; DELETE FROM sale_items; DELETE FROM returns; DELETE FROM return_items; DELETE FROM payment_accounts;`,
    );
    core.setActiveStoreId(null);
  });

  function renderData() {
    const queryClient = new QueryClient();
    const wrapper = ({ children }: { children: React.ReactNode }) =>
      React.createElement(QueryClientProvider, { client: queryClient }, children);
    return renderHook(() => useDailyCloseData(reportDate), { wrapper });
  }

  const cashRefunded = (data: { netCashBreakdown: { lines: { label: string; amount: number }[] } }) =>
    -(data.netCashBreakdown.lines.find((l) => l.label === "Cash refunded on returns")?.amount ?? 0);

  it("prorates a full refund of a mixed sale across its actual cash/card split, not all from cash", async () => {
    const paymentDetails = JSON.stringify({
      splits: [
        { method: "cash", amount: 3000 },
        { method: "card", amount: 7000 },
      ],
    });
    db.run(
      `INSERT INTO sales (id, transaction_number, subtotal, total_amount, payment_method, payment_details, transaction_date)
       VALUES ('s1', 'TXN1', 10000, 10000, 'mixed', ?, '2026-09-18T10:00:00.000Z')`,
      [paymentDetails],
    );
    db.run(
      `INSERT INTO sale_items (id, sale_id, product_id, quantity, unit_price, cost_price, total_price)
       VALUES ('si1', 's1', 'p1', 1, 10000, 5000, 10000)`,
    );
    db.run(
      `INSERT INTO returns (id, sale_id, user_id, total_refunded, created_at)
       VALUES ('r1', 's1', 'u1', 10000, '2026-09-18T11:00:00.000Z')`,
    );

    const { result } = renderData();
    await waitFor(() => expect(result.current.salesToday.length).toBe(1));
    await waitFor(() => expect(result.current.returnsToday.length).toBe(1));

    expect(cashRefunded(result.current)).toBe(3000);
    expect(result.current.netCashExpected).toBe(0);
    expect(result.current.aggregatedTotals.cash).toBe(3000);
    expect(result.current.aggregatedTotals.card).toBe(7000);
  });

  it("takes only the cash share of a refunded cash and credit split out of the drawer, leaving credit sales gross", async () => {
    const paymentDetails = JSON.stringify({
      splits: [
        { method: "cash", amount: 3000 },
        { method: "credit", amount: 7000 },
      ],
    });
    db.run(
      `INSERT INTO sales (id, transaction_number, subtotal, total_amount, payment_method, payment_details, transaction_date)
       VALUES ('s1', 'TXN1', 10000, 10000, 'mixed', ?, '2026-09-18T10:00:00.000Z')`,
      [paymentDetails],
    );
    db.run(
      `INSERT INTO sale_items (id, sale_id, product_id, quantity, unit_price, cost_price, total_price)
       VALUES ('si1', 's1', 'p1', 1, 10000, 5000, 10000)`,
    );
    // A full refund, including forgiving the 7000 credit debt.
    db.run(
      `INSERT INTO returns (id, sale_id, user_id, total_refunded, created_at)
       VALUES ('r1', 's1', 'u1', 10000, '2026-09-18T11:00:00.000Z')`,
    );

    const { result } = renderData();
    await waitFor(() => expect(result.current.salesToday.length).toBe(1));
    await waitFor(() => expect(result.current.returnsToday.length).toBe(1));

    expect(cashRefunded(result.current)).toBe(3000);
    expect(result.current.netCashExpected).toBe(0);
    expect(result.current.aggregatedTotals.credit).toBe(7000);
  });

  it("prorates a partial refund proportionally across the original split", async () => {
    const paymentDetails = JSON.stringify({
      splits: [
        { method: "cash", amount: 6000 },
        { method: "card", amount: 4000 },
      ],
    });
    db.run(
      `INSERT INTO sales (id, transaction_number, subtotal, total_amount, payment_method, payment_details, transaction_date)
       VALUES ('s1', 'TXN1', 10000, 10000, 'mixed', ?, '2026-09-18T10:00:00.000Z')`,
      [paymentDetails],
    );
    db.run(
      `INSERT INTO sale_items (id, sale_id, product_id, quantity, unit_price, cost_price, total_price)
       VALUES ('si1', 's1', 'p1', 1, 10000, 5000, 10000)`,
    );
    // A partial refund of half the sale.
    db.run(
      `INSERT INTO returns (id, sale_id, user_id, total_refunded, created_at)
       VALUES ('r1', 's1', 'u1', 5000, '2026-09-18T11:00:00.000Z')`,
    );

    const { result } = renderData();
    await waitFor(() => expect(result.current.salesToday.length).toBe(1));
    await waitFor(() => expect(result.current.returnsToday.length).toBe(1));

    expect(cashRefunded(result.current)).toBe(3000);
    expect(result.current.netCashExpected).toBe(3000);
    expect(result.current.aggregatedTotals.cash).toBe(6000);
    expect(result.current.aggregatedTotals.card).toBe(4000);
  });
  it("keeps the change handed back on an over-tendered split sale out of cash expected", async () => {
    const paymentDetails = JSON.stringify({
      splits: [
        { method: "cash", amount: 800 },
        { method: "transfer", amount: 300 },
      ],
    });
    db.run(
      `INSERT INTO sales (id, transaction_number, subtotal, total_amount, change_given, payment_method, payment_details, transaction_date)
       VALUES ('s1', 'TXN1', 1000, 1000, 100, 'mixed', ?, '2026-09-18T10:00:00.000Z')`,
      [paymentDetails],
    );

    const { result } = renderData();
    await waitFor(() => expect(result.current.salesToday.length).toBe(1));

    expect(result.current.aggregatedTotals.cash).toBe(700);
    expect(result.current.aggregatedTotals.transfer).toBe(300);
    expect(result.current.aggregatedTotals.total).toBe(1000);
  });
});
