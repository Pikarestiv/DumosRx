import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import initSqlJs, { type Database } from "sql.js";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));

const at = (h: number) => new Date(2026, 11, 15, h).toISOString();
const FROM = new Date(2026, 11, 15).toISOString();
const TO = new Date(2026, 11, 15, 23, 59, 59).toISOString();

const mixed = (splits: { method: string; amount: number }[]) => JSON.stringify({ splits });

describe("payment method filters count split sales under each method they used", () => {
  let db: Database;
  let core: typeof import("@/lib/db/core");
  let reports: typeof import("@/lib/db/queries/reports");

  beforeAll(async () => {
    core = await import("@/lib/db/core");
    reports = await import("@/lib/db/queries/reports");
    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    const { runSchemaMigrations, makeSqlJsAdapter } = await import("@/lib/db/schema-migrations");
    await runSchemaMigrations(makeSqlJsAdapter(db));
    core.__setDatabaseForTesting(db);
  });

  const sale = (id: string, method: string, total: number, details: string | null = null, change = 0, tax = 0) => {
    db.run(
      `INSERT INTO sales (id, transaction_number, store_id, user_id, payment_method, payment_details, total_amount, subtotal, tax_amount, change_given, transaction_date, _deleted)
       VALUES (?, ?, 'store-a', 'u1', ?, ?, ?, ?, ?, ?, ?, 0)`,
      [id, `TXN-${id}`, method, details, total, total, tax, change, at(10)],
    );
    db.run(
      `INSERT INTO sale_items (id, sale_id, product_id, quantity, unit_price, total_price, cost_price, store_id, _deleted)
       VALUES (?, ?, 'p1', 1, ?, ?, 0, 'store-a', 0)`,
      [`i-${id}`, id, total, total],
    );
  };

  beforeEach(() => {
    db.run("DELETE FROM sales; DELETE FROM sale_items; DELETE FROM returns; DELETE FROM products;");
    db.run("INSERT INTO products (id, name, store_id, _deleted) VALUES ('p1', 'Visita Soap', 'store-a', 0)");
    core.setActiveStoreId("store-a");
    sale("cash", "cash", 1000);
    sale("card", "card", 500);
    sale("split", "mixed", 1000, mixed([{ method: "cash", amount: 800 }, { method: "transfer", amount: 300 }]), 100);
    sale("mobile", "mixed", 400, mixed([{ method: "mobile", amount: 100 }, { method: "credit", amount: 300 }]));
    sale("broken", "mixed", 200, "not json");
  });

  it("counts only the cash part of a split sale, net of the change handed back", async () => {
    const days = await reports.getDailySalesTotals(FROM, TO, { paymentMethod: "cash" });
    expect(days).toEqual([{ day: "2026-12-15", total: 1700, transactions: 2 }]);
  });

  it("folds mobile splits into transfer", async () => {
    const days = await reports.getDailySalesTotals(FROM, TO, { paymentMethod: "transfer" });
    expect(days[0].total).toBeCloseTo(400);
    expect(days[0].transactions).toBe(2);
  });

  it("does not double count anything when no method is chosen", async () => {
    const days = await reports.getDailySalesTotals(FROM, TO);
    expect(days[0].total).toBe(3100);
    expect(days[0].transactions).toBe(5);
  });

  it("keeps the Split option meaning sales paid more than one way", async () => {
    const days = await reports.getDailySalesTotals(FROM, TO, { paymentMethod: "mixed" });
    expect(days[0].total).toBe(1600);
  });

  it("shows each sale's own total and the filtered method's part on Detailed Sales", async () => {
    const rows = await reports.fetchSalesReportData(FROM, TO, { paymentMethod: "cash" });
    const byId = Object.fromEntries(rows.map((r) => [r["Transaction #"], r]));
    expect(Object.keys(byId).sort()).toEqual(["TXN-cash", "TXN-split"]);
    expect(byId["TXN-split"].Total).toBe(1000);
    expect(byId["TXN-split"]["Paid by Method"]).toBe(700);
    expect(byId["TXN-cash"]["Paid by Method"]).toBe(1000);
    expect(byId["TXN-split"]["Payment Method"]).toBe("Split");
  });

  it("weights Top Sellers revenue and quantity by the method's share, keeping the unit price", async () => {
    const rows = await reports.fetchTopSellersReportData(FROM, TO, { paymentMethod: "credit" });
    expect(rows[0].Revenue).toBeCloseTo(300);
    expect(rows[0]["Qty Sold"]).toBeCloseTo(0.75);
    expect(rows[0]["Avg Price"]).toBe(400);
  });

  it("weights Analytics revenue by the method's share", async () => {
    const metrics = await reports.getBIMetrics(FROM, new Date(2026, 11, 14).toISOString(), { paymentMethod: "cash" }, TO);
    expect(metrics.revenueData[0].total).toBeCloseTo(1700);
    expect(metrics.transactionData[0].count).toBe(2);
  });

  it("prorates a refund on a split sale to the method's share", async () => {
    db.run(
      `INSERT INTO returns (id, sale_id, user_id, total_refunded, store_id, created_at, _deleted) VALUES ('r1', 'split', 'u1', 500, 'store-a', ?, 0)`,
      [at(12)],
    );
    const metrics = await reports.getBIMetrics(FROM, new Date(2026, 11, 14).toISOString(), { paymentMethod: "transfer" }, TO);
    expect(metrics.totalRefundsData[0].total).toBeCloseTo(150);
  });

  it("splits the period's sales by method and the buckets add up to total sales", async () => {
    const breakdown = await reports.getPaymentMethodBreakdown(FROM, TO);
    expect(breakdown).toEqual({ cash: 1700, card: 500, transfer: 400, credit: 300, other: 200 });
    const sum = Object.values(breakdown).reduce((a, b) => a + b, 0);
    expect(sum).toBeCloseTo(3100);
  });
});
