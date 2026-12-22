import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import initSqlJs, { type Database } from "sql.js";
import { busiestWindows, whereEachHundredWent } from "@/lib/utils/analytics-insights";
import { useTimeFormatPreference } from "@/lib/store/use-time-format-preference";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));

const at = (day: number, hour: number) => new Date(2026, 11, day, hour, 15).toISOString();
const FROM = new Date(2026, 11, 1).toISOString();
const TO = new Date(2026, 11, 31, 23, 59).toISOString();

describe("busiestWindows", () => {
  beforeEach(() => useTimeFormatPreference.getState().setTimeFormat("24h"));

  it("groups sales into three-hour clock ranges and leaves out empty ones", () => {
    const windows = busiestWindows([
      { hour: 9, sales: 2, total: 300 },
      { hour: 11, sales: 1, total: 100 },
      { hour: 13, sales: 4, total: 900 },
      { hour: 23, sales: 1, total: 50 },
    ]);
    expect(windows).toEqual([
      { label: "09:00–12:00", sales: 3, total: 400 },
      { label: "12:00–15:00", sales: 4, total: 900 },
      { label: "21:00–24:00", sales: 1, total: 50 },
    ]);
  });

  it("returns nothing when there were no sales", () => {
    expect(busiestWindows([])).toEqual([]);
  });
});

describe("whereEachHundredWent", () => {
  it("splits each ₦100 of sales into goods, running costs and profit kept", () => {
    expect(whereEachHundredWent({ sales: 2000, costOfGoods: 1000, expenses: 500 })).toEqual({
      costOfGoods: 50,
      expenses: 25,
      kept: 25,
    });
  });

  it("keeps nothing when costs exceed sales, and nothing at all without sales", () => {
    expect(whereEachHundredWent({ sales: 100, costOfGoods: 80, expenses: 40 })?.kept).toBe(0);
    expect(whereEachHundredWent({ sales: 0, costOfGoods: 10, expenses: 0 })).toBeNull();
  });
});

describe("analytics insight queries", () => {
  let db: Database;
  let core: typeof import("@/lib/db/core");
  let q: typeof import("@/lib/db/queries/analytics-insights");

  beforeAll(async () => {
    core = await import("@/lib/db/core");
    q = await import("@/lib/db/queries/analytics-insights");
    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    const { runSchemaMigrations, makeSqlJsAdapter } = await import("@/lib/db/schema-migrations");
    await runSchemaMigrations(makeSqlJsAdapter(db));
    core.__setDatabaseForTesting(db);
  });

  beforeEach(() => {
    db.run(`DELETE FROM sales; DELETE FROM returns; DELETE FROM customers; DELETE FROM users; DELETE FROM expenses;
      DELETE FROM products; DELETE FROM stock_batches;`);
    core.setActiveStoreId("store-a");
    db.run(`INSERT INTO users (id, first_name, last_name, username, store_id, _deleted) VALUES ('u1', 'Ada', 'Obi', 'ada', 'store-a', 0), ('u2', 'Bola', 'Ade', 'bola', 'store-a', 0)`);
    db.run(`INSERT INTO customers (id, first_name, last_name, outstanding_balance, store_id, _deleted) VALUES ('c1', '[Customer', 'A]', 500, 'store-a', 0)`);
    const sale = (id: string, user: string, customer: string | null, total: number, discount: number, hour: number) =>
      db.run(
        `INSERT INTO sales (id, transaction_number, store_id, user_id, customer_id, payment_method, total_amount, subtotal, discount_total, transaction_date, _deleted)
         VALUES (?, ?, 'store-a', ?, ?, 'cash', ?, ?, ?, ?, 0)`,
        [id, `TXN-${id}`, user, customer, total, total, discount, at(10, hour)],
      );
    sale("1", "u1", "c1", 1000, 0, 9);
    sale("2", "u1", null, 500, 50, 13);
    sale("3", "u2", null, 300, 0, 13);
    db.run(`INSERT INTO returns (id, sale_id, user_id, total_refunded, created_at, store_id, _deleted) VALUES ('r1', '2', 'u2', 200, ?, 'store-a', 0)`, [at(11, 10)]);
    db.run(`INSERT INTO expenses (id, user_id, category, amount, date, payment_method, store_id, _deleted) VALUES
      ('e1', 'u1', 'Fuel', 150, '2026-12-10', 'cash', 'store-a', 0), ('e2', 'u1', 'Rent', 9999, '2026-12-10', 'transfer', 'store-a', 0)`);
  });

  it("counts sales per hour of the store's day", async () => {
    expect(await q.getSalesByHour(FROM, TO)).toEqual([
      { hour: 9, sales: 1, total: 1000 },
      { hour: 13, sales: 2, total: 800 },
    ]);
  });

  it("says how much went to named customers versus walk-ins", async () => {
    const summary = await q.getCustomerSalesSummary(FROM, TO);
    expect(summary).toMatchObject({ transactions: 3, namedTransactions: 1, walkInTotal: 800, customersWhoBought: 1 });
    expect(summary.topCustomers).toEqual([{ name: "[Customer A]", sales: 1, spent: 1000, owes: 500 }]);
  });

  it("gives each staff member's sales, refunds given, discounts and cash paid out", async () => {
    const staff = await q.getStaffSummary(FROM, TO);
    expect(staff).toEqual([
      { id: "u1", name: "Ada Obi", sales: 2, total: 1500, refunds: 0, discounts: 50, paidOut: 150 },
      { id: "u2", name: "Bola Ade", sales: 1, total: 300, refunds: 200, discounts: 0, paidOut: 0 },
    ]);
  });

  it("keeps a since-deleted staff member's figures so the staff rows still add up to the store's totals", async () => {
    db.run(`UPDATE users SET _deleted = 1 WHERE id = 'u2'`);
    const staff = await q.getStaffSummary(FROM, TO);
    expect(staff.map((row) => row.name)).toEqual(["Ada Obi", "Bola Ade"]);
    expect(staff.reduce((sum, row) => sum + row.total, 0)).toBe(1800);
    expect(staff.reduce((sum, row) => sum + row.refunds, 0)).toBe(200);
  });

  it("values stock at selling price", async () => {
    db.run(`INSERT INTO products (id, name, selling_price, store_id, _deleted) VALUES ('p1', 'A', 100, 'store-a', 0)`);
    db.run(`INSERT INTO stock_batches (id, product_id, quantity, cost_price, store_id, _deleted) VALUES ('b1', 'p1', 3, 60, 'store-a', 0), ('b2', 'p1', 2, 60, 'store-a', 1)`);
    expect(await q.getStockValueAtSellingPrice()).toBe(300);
  });
});
