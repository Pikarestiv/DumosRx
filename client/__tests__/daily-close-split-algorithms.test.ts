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
  useStore: () => ({ storeProfile: { currency: "NGN" }, storeType: "pharmacy" }),
}));

describe("Daily close's export totals and its on-screen payment cards", () => {
  let db: Database;
  let core: typeof import("@/lib/db/core");
  let useDailyCloseData: typeof import("@/lib/hooks/use-daily-close-data").useDailyCloseData;
  let daySalesTotals: typeof import("@/lib/utils/sale-payment-parts").daySalesTotals;

  beforeAll(async () => {
    core = await import("@/lib/db/core");
    ({ useDailyCloseData } = await import("@/lib/hooks/use-daily-close-data"));
    ({ daySalesTotals } = await import("@/lib/utils/sale-payment-parts"));
    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    core.__setDatabaseForTesting(db);
  });

  beforeEach(() => {
    db.run("DELETE FROM sales; DELETE FROM sale_items; DELETE FROM returns; DELETE FROM return_items;");
    core.setActiveStoreId(null);
  });

  const mixedSale = (id: string, splits: { method: string; amount: number }[], change: number) =>
    db.run(
      `INSERT INTO sales (id, transaction_number, subtotal, total_amount, payment_method, payment_details, change_given, transaction_date)
       VALUES (?, ?, 1000, 1000, 'mixed', ?, ?, '2026-12-15T10:00:00.000Z')`,
      [id, `TXN-${id}`, JSON.stringify({ splits }), change],
    );

  async function bothViews() {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    const wrapper = ({ children }: { children: React.ReactNode }) => React.createElement(QueryClientProvider, { client: queryClient }, children);
    const { result } = renderHook(() => useDailyCloseData("2026-12-15", false), { wrapper });
    await waitFor(() => expect(result.current.isLoaded).toBe(true));
    const exported = result.current.aggregatedTotals;
    const onScreen = daySalesTotals(result.current.salesToday).byMethod;
    return {
      exported: { cash: exported.cash, card: exported.card, transfer: exported.transfer, credit: exported.credit, other: exported.other },
      onScreen,
    };
  }

  it("agree on an ordinary split with change given from the cash", async () => {
    mixedSale("s1", [{ method: "cash", amount: 700 }, { method: "transfer", amount: 500 }], 200);
    const { exported, onScreen } = await bothViews();
    expect(onScreen).toEqual({ cash: 500, card: 0, transfer: 500, credit: 0, other: 0 });
    expect(exported).toEqual(onScreen);
  });

  it.fails("A-568: agree when the change is more than the cash part of a split", async () => {
    mixedSale("s1", [{ method: "cash", amount: 100 }, { method: "transfer", amount: 1100 }], 200);
    const { exported, onScreen } = await bothViews();
    expect(onScreen.cash + onScreen.transfer).toBe(1000);
    expect(exported).toEqual(onScreen);
  });

  it.fails("A-568: agree on a split recorded with the legacy mobile method", async () => {
    mixedSale("s1", [{ method: "cash", amount: 500 }, { method: "mobile", amount: 500 }], 0);
    const { exported, onScreen } = await bothViews();
    expect(onScreen.transfer).toBe(500);
    expect(exported).toEqual(onScreen);
  });
});
