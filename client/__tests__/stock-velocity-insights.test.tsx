import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import initSqlJs, { type Database } from "sql.js";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));

let hasCostPermission = true;
vi.mock("@/lib/hooks/use-permissions", () => ({
  useHasPermission: (key: string) =>
    key === "view_cost_fields" ? hasCostPermission : true,
}));

vi.mock("@/lib/hooks/use-stock-visibility", () => ({
  useStockVisibility: () => ({ canSeeQuantities: true }),
}));

vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({
    storeProfile: { id: "s1", currency: "NGN" },
  }),
}));

function isoDaysOffset(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

describe("Dead Stock & Will Expire Before Sold (real SQLite)", () => {
  let db: Database;
  let core: typeof import("@/lib/db/core");
  let getDeadStockExposure: typeof import("@/lib/db/queries/stock-velocity-insights").getDeadStockExposure;
  let getWillExpireBeforeSold: typeof import("@/lib/db/queries/stock-velocity-insights").getWillExpireBeforeSold;
  let StockCapitalInsights: typeof import("@/components/stock-batch/stock-capital-insights").StockCapitalInsights;

  beforeAll(async () => {
    core = await import("@/lib/db/core");
    const mod = await import("@/lib/db/queries/stock-velocity-insights");
    getDeadStockExposure = mod.getDeadStockExposure;
    getWillExpireBeforeSold = mod.getWillExpireBeforeSold;
    ({ StockCapitalInsights } = await import("@/components/stock-batch/stock-capital-insights"));

    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const { runSchemaMigrations, makeSqlJsAdapter } = await import("@/lib/db/schema-migrations");
    const SQL = await initSqlJs({
      locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm"),
    });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    await runSchemaMigrations(makeSqlJsAdapter(db));
    core.__setDatabaseForTesting(db);
  });

  beforeEach(() => {
    cleanup();
    hasCostPermission = true;
    core.setActiveStoreId("s1");
    db.run(`
      DELETE FROM return_items;
      DELETE FROM returns;
      DELETE FROM sale_items;
      DELETE FROM sales;
      DELETE FROM stock_batches;
      DELETE FROM products;
    `);
  });

  it("computes exact 30/60/90-day Dead Stock cash, nets out returns, excludes brand-new stock, and scopes by store", async () => {
    const oldDate = isoDaysOffset(-120);
    const midDate = isoDaysOffset(-45);
    const brandNewDate = isoDaysOffset(-3);
    const fiveDaysAgo = isoDaysOffset(-5);

    db.run(
      `INSERT INTO products (id, store_id, name, base_unit, selling_price, created_at)
       VALUES ('p-dead', 's1', 'Slow Syrup', 'Bottle', 2200, ?)`,
      [oldDate],
    );
    db.run(
      `INSERT INTO stock_batches (id, store_id, product_id, batch_number, quantity, cost_price, created_at)
       VALUES ('b-dead', 's1', 'p-dead', 'LOT-1', 20, 1500, ?)`,
      [oldDate],
    );

    db.run(
      `INSERT INTO products (id, store_id, name, base_unit, selling_price, created_at)
       VALUES ('p-mid', 's1', 'Seasonal Cream', 'Tube', 1200, ?)`,
      [oldDate],
    );
    db.run(
      `INSERT INTO stock_batches (id, store_id, product_id, batch_number, quantity, cost_price, created_at)
       VALUES ('b-mid', 's1', 'p-mid', 'LOT-2', 10, 800, ?)`,
      [oldDate],
    );
    db.run(
      `INSERT INTO sales (id, store_id, transaction_number, subtotal, total_amount, payment_status, transaction_date, created_at)
       VALUES ('sale-45d', 's1', 'TX-45', 1200, 1200, 'completed', ?, ?)`,
      [midDate, midDate],
    );
    db.run(
      `INSERT INTO sale_items (id, sale_id, product_id, quantity, unit_price, total_price, created_at)
       VALUES ('si-45d', 'sale-45d', 'p-mid', 1, 1200, 1200, ?)`,
      [midDate],
    );

    db.run(
      `INSERT INTO products (id, store_id, name, base_unit, selling_price, created_at)
       VALUES ('p-ret', 's1', 'Returned Inhaler', 'Puff', 3000, ?)`,
      [oldDate],
    );
    db.run(
      `INSERT INTO stock_batches (id, store_id, product_id, batch_number, quantity, cost_price, created_at)
       VALUES ('b-ret', 's1', 'p-ret', 'LOT-3', 5, 2000, ?)`,
      [oldDate],
    );
    db.run(
      `INSERT INTO sales (id, store_id, transaction_number, subtotal, total_amount, payment_status, transaction_date, created_at)
       VALUES ('sale-5d', 's1', 'TX-5', 6000, 6000, 'completed', ?, ?)`,
      [fiveDaysAgo, fiveDaysAgo],
    );
    db.run(
      `INSERT INTO sale_items (id, sale_id, product_id, quantity, unit_price, total_price, created_at)
       VALUES ('si-5d', 'sale-5d', 'p-ret', 2, 3000, 6000, ?)`,
      [fiveDaysAgo],
    );
    db.run(
      `INSERT INTO returns (id, store_id, sale_id, user_id, total_refunded, created_at)
       VALUES ('ret-1', 's1', 'sale-5d', 'u1', 6000, ?)`,
      [fiveDaysAgo],
    );
    db.run(
      `INSERT INTO return_items (id, return_id, product_id, quantity, unit_price, subtotal, created_at)
       VALUES ('ri-1', 'ret-1', 'p-ret', 2, 3000, 6000, ?)`,
      [fiveDaysAgo],
    );

    db.run(
      `INSERT INTO products (id, store_id, name, base_unit, selling_price, created_at)
       VALUES ('p-new', 's1', 'Fresh Arrival', 'Pack', 7000, ?)`,
      [brandNewDate],
    );
    db.run(
      `INSERT INTO stock_batches (id, store_id, product_id, batch_number, quantity, cost_price, created_at)
       VALUES ('b-new', 's1', 'p-new', 'LOT-NEW', 10, 5000, ?)`,
      [brandNewDate],
    );

    db.run(
      `INSERT INTO products (id, store_id, name, base_unit, selling_price, created_at)
       VALUES ('p-s2', 's2', 'Branch B Item', 'Pack', 12000, ?)`,
      [oldDate],
    );
    db.run(
      `INSERT INTO stock_batches (id, store_id, product_id, batch_number, quantity, cost_price, created_at)
       VALUES ('b-s2', 's2', 'p-s2', 'LOT-S2', 10, 9000, ?)`,
      [oldDate],
    );

    const report30 = await getDeadStockExposure(30);
    expect(report30.items.map((i) => i.productId)).toEqual(["p-dead", "p-ret", "p-mid"]);
    expect(report30.trappedCostValue).toBe(30000 + 10000 + 8000);

    const report60 = await getDeadStockExposure(60);
    expect(report60.items.map((i) => i.productId)).toEqual(["p-dead", "p-ret"]);
    expect(report60.trappedCostValue).toBe(40000);

    const report90 = await getDeadStockExposure(90);
    expect(report90.items.map((i) => i.productId)).toEqual(["p-dead", "p-ret"]);
  });

  it("reports dead stock on a product whose legacy is_active is 0 (A-440)", async () => {
    const oldDate = isoDaysOffset(-120);
    db.run(
      `INSERT INTO products (id, store_id, name, base_unit, selling_price, is_active, created_at)
       VALUES ('p-off', 's1', 'Wrongly Deactivated', 'Pack', 500, 0, ?)`,
      [oldDate],
    );
    db.run(
      `INSERT INTO stock_batches (id, store_id, product_id, batch_number, quantity, cost_price, created_at)
       VALUES ('b-off', 's1', 'p-off', 'LOT-OFF', 4, 300, ?)`,
      [oldDate],
    );

    const report = await getDeadStockExposure(30);
    expect(report.items.map((i) => i.productId)).toEqual(["p-off"]);
    expect(report.trappedCostValue).toBe(1200);
  });

  it("projects FEFO cumulative expiry risk against 30-day sales velocity", async () => {
    const tenDaysAgo = isoDaysOffset(-10);
    db.run(
      `INSERT INTO products (id, store_id, name, base_unit, selling_price, created_at)
       VALUES ('p-vel', 's1', 'Cipro 500mg', 'Pack', 1500, '2026-01-01')`,
    );
    db.run(
      `INSERT INTO stock_batches (id, store_id, product_id, batch_number, quantity, cost_price, expiry_date, created_at)
       VALUES ('b-safe', 's1', 'p-vel', 'LOT-SAFE', 15, 1000, ?, '2026-01-01')`,
      [isoDaysOffset(20)],
    );
    db.run(
      `INSERT INTO stock_batches (id, store_id, product_id, batch_number, quantity, cost_price, expiry_date, created_at)
       VALUES ('b-risk', 's1', 'p-vel', 'LOT-RISK', 40, 1000, ?, '2026-01-02')`,
      [isoDaysOffset(30)],
    );
    db.run(
      `INSERT INTO sales (id, store_id, transaction_number, subtotal, total_amount, payment_status, transaction_date, created_at)
       VALUES ('s-vel', 's1', 'TX-VEL', 45000, 45000, 'completed', ?, ?)`,
      [tenDaysAgo, tenDaysAgo],
    );
    db.run(
      `INSERT INTO sale_items (id, sale_id, product_id, quantity, unit_price, total_price, created_at)
       VALUES ('si-vel', 's-vel', 'p-vel', 30, 1500, 45000, ?)`,
      [tenDaysAgo],
    );

    const risk = await getWillExpireBeforeSold(180);
    expect(risk.totalBatches).toBe(1);
    expect(risk.items[0].batchId).toBe("b-risk");
    expect(risk.items[0].projectedSoldUnits).toBe(15);
    expect(risk.items[0].atRiskUnits).toBe(25);
    expect(risk.atRiskCostValue).toBe(25000);
  });

  it("hides cost figures and shows retail value when view_cost_fields is withheld", async () => {
    hasCostPermission = false;
    const oldDate = isoDaysOffset(-95);
    db.run(
      `INSERT INTO products (id, store_id, name, base_unit, selling_price, created_at)
       VALUES ('p-cost-hide', 's1', 'Vitamin C', 'Bottle', 1200, ?)`,
      [oldDate],
    );
    db.run(
      `INSERT INTO stock_batches (id, store_id, product_id, batch_number, quantity, cost_price, created_at)
       VALUES ('b-cost-hide', 's1', 'p-cost-hide', 'LOT-VC', 10, 777, ?)`,
      [oldDate],
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const onSelect = vi.fn();
    render(
      <QueryClientProvider client={qc}>
        <StockCapitalInsights onSelectProduct={onSelect} />
      </QueryClientProvider>,
    );

    await waitFor(() => expect(screen.getByText("Vitamin C")).toBeTruthy());
    expect(document.body.textContent).not.toContain("7,770");
    expect(document.body.textContent).toContain("12,000");

    fireEvent.click(screen.getByText("Vitamin C"));
    expect(onSelect).toHaveBeenCalledWith("p-cost-hide");
  });
});
