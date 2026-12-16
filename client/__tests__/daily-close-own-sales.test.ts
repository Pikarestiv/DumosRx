import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import initSqlJs, { type Database } from "sql.js";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));

describe("Daily Close for one staff member's own sales", () => {
  let db: Database;
  let core: typeof import("@/lib/db/core");
  let getDailyCloseData: typeof import("@/lib/db/queries/sales").getDailyCloseData;
  let getCashExpensesForDate: typeof import("@/lib/db/queries/finance").getCashExpensesForDate;

  beforeAll(async () => {
    core = await import("@/lib/db/core");
    ({ getDailyCloseData } = await import("@/lib/db/queries/sales"));
    ({ getCashExpensesForDate } = await import("@/lib/db/queries/finance"));
    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    const { runSchemaMigrations, makeSqlJsAdapter } = await import("@/lib/db/schema-migrations");
    await runSchemaMigrations(makeSqlJsAdapter(db));
    core.__setDatabaseForTesting(db);
  });

  beforeEach(() => {
    db.run("DELETE FROM sales; DELETE FROM sale_items; DELETE FROM returns; DELETE FROM return_items; DELETE FROM expenses;");
    core.setActiveStoreId("store-a");
    const at = new Date(2026, 11, 15, 10).toISOString();
    for (const [id, user] of [["s1", "u1"], ["s2", "u2"]]) {
      db.run(`INSERT INTO sales (id, transaction_number, store_id, user_id, payment_method, total_amount, subtotal, transaction_date, _deleted) VALUES (?, ?, 'store-a', ?, 'cash', 1000, 1000, ?, 0)`, [id, `TXN-${id}`, user, at]);
      db.run(`INSERT INTO sale_items (id, sale_id, product_id, quantity, unit_price, total_price, store_id, _deleted) VALUES (?, ?, 'p1', 1, 1000, 1000, 'store-a', 0)`, [`i-${id}`, id]);
    }
    db.run(`INSERT INTO returns (id, sale_id, user_id, total_refunded, created_at, store_id, _deleted) VALUES ('r2', 's2', 'u1', 300, ?, 'store-a', 0)`, [at]);
    db.run(`INSERT INTO expenses (id, user_id, category, amount, date, payment_method, store_id, _deleted) VALUES ('e1', 'u1', 'Fuel', 100, '2026-12-15', 'cash', 'store-a', 0), ('e2', 'u2', 'Fuel', 900, '2026-12-15', 'cash', 'store-a', 0)`);
  });

  it("keeps the whole store's day when no staff member is given", async () => {
    const day = await getDailyCloseData("2026-12-15", "pharmacy");
    expect(day.salesToday).toHaveLength(2);
    expect(day.returnsToday).toHaveLength(1);
    expect(await getCashExpensesForDate("2026-12-15")).toBe(1000);
  });

  it("limits sales, their items and refunds to the staff member's own sales", async () => {
    const mine = await getDailyCloseData("2026-12-15", "pharmacy", "u1");
    expect(mine.salesToday.map((s) => s.id)).toEqual(["s1"]);
    expect(mine.itemsToday).toHaveLength(1);
    expect(mine.returnsToday).toHaveLength(0);
    const theirs = await getDailyCloseData("2026-12-15", "pharmacy", "u2");
    expect(theirs.returnsToday.map((r) => r.id)).toEqual(["r2"]);
  });

  it("counts only the cash expenses the staff member paid out", async () => {
    expect(await getCashExpensesForDate("2026-12-15", "u1")).toBe(100);
  });
});
