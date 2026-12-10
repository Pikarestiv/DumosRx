import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import initSqlJs, { type Database } from "sql.js";
import React, { type ReactNode } from "react";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));

const STORE = "store1";

describe("untracked menu items leave the stock lists", () => {
  let db: Database;

  beforeAll(async () => {
    const core = await import("@/lib/db/core");
    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    const { runSchemaMigrations, makeSqlJsAdapter } = await import("@/lib/db/schema-migrations");
    await runSchemaMigrations(makeSqlJsAdapter(db));
    core.__setDatabaseForTesting(db);
    core.setActiveStoreId(STORE);
  });

  beforeEach(() => {
    db.run(
      `DELETE FROM products; DELETE FROM stock_batches; DELETE FROM stock_movements; DELETE FROM _sync_state;
       DELETE FROM _pending_stock_deltas;`,
    );
    db.run(
      `INSERT INTO products (id, name, reorder_level, store_id, _deleted) VALUES
         ('tracked', 'paracetamol', 10, '${STORE}', 0),
         ('pizza', 'chicken pizza', 10, '${STORE}', 0)`,
    );
    db.run("UPDATE products SET track_stock = 0 WHERE id = 'pizza'");
    db.run(
      `INSERT INTO stock_batches (id, product_id, quantity, cost_price, is_active, _deleted, store_id) VALUES
         ('b-tracked', 'tracked', 0, 50, 1, 0, '${STORE}'),
         ('b-phantom', 'pizza', 0, 0, 1, 0, '${STORE}')`,
    );
    db.run(
      `INSERT INTO stock_movements (id, product_id, stock_batch_id, movement_type, quantity, _deleted, movement_date) VALUES
         ('m1', 'tracked', 'b-tracked', 'sale', -4, 0, '2026-11-01'),
         ('m2', 'pizza', 'b-phantom', 'sale', -3, 0, '2026-11-01')`,
    );
    db.run(
      `INSERT INTO _sync_state (store_id, table_name, last_synced_at, server_cursor)
       VALUES ('${STORE}', 'stock_movements', '2026-11-02T00:00:00Z', NULL)`,
    );
  });

  it("lists only the tracked product as low on stock", async () => {
    const { getLowStockAlerts } = await import("@/lib/db/queries/inventory-alerts");

    expect((await getLowStockAlerts()).map((a) => a.product)).toEqual(["paracetamol"]);
  });

  it("counts only the tracked product as critical", async () => {
    const { getStockBatchStats } = await import("@/lib/db/queries/inventory-stats");

    expect(Number((await getStockBatchStats()).critical_stock_count)).toBe(1);
  });

  it("leaves the untracked phantom batch out of the oversold alerts", async () => {
    const { getOversoldAlerts } = await import("@/lib/db/queries/inventory-alerts");

    expect((await getOversoldAlerts()).map((a) => a.product)).toEqual(["paracetamol"]);
  });

  it("leaves the untracked phantom batch out of the integrity check", async () => {
    const { verifyStockIntegrity } = await import("@/lib/db/sync-engine/stock-integrity");

    const report = await verifyStockIntegrity();
    expect(report.checked).toBe(1);
    expect(report.divergedBatches.map((b) => b.batchId)).not.toContain("b-phantom");
  });

  it("leaves the untracked product out of the purchase order product list", async () => {
    const { getActiveProductsForPO } = await import("@/lib/db/queries/procurement");

    expect((await getActiveProductsForPO()).map((p) => p.id)).toEqual(["tracked"]);
  });

  it("leaves the untracked product off the stock audit count sheet", async () => {
    const { useAuditSheetSource } = await import("@/lib/hooks/use-audit-sheet-source");
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    const wrapper = ({ children }: { children: ReactNode }) =>
      React.createElement(QueryClientProvider, { client }, children);

    const { result } = renderHook(() => useAuditSheetSource(), { wrapper });

    await waitFor(() => expect(result.current.rawProducts.length).toBeGreaterThan(0));
    expect(result.current.rawProducts.map((p) => p.id)).toEqual(["tracked"]);
  });
});
