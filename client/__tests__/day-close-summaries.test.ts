import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import initSqlJs, { type Database } from "sql.js";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));

const at = (day: number, hour = 10) => new Date(2026, 11, day, hour).toISOString();
const FROM = new Date(2026, 11, 12).toISOString();
const TO = new Date(2026, 11, 15, 23, 59, 59).toISOString();

describe("getDayCloseSummaries", () => {
  let db: Database;
  let core: typeof import("@/lib/db/core");
  let getDayCloseSummaries: typeof import("@/lib/db/queries/day-close-summaries").getDayCloseSummaries;

  beforeAll(async () => {
    core = await import("@/lib/db/core");
    ({ getDayCloseSummaries } = await import("@/lib/db/queries/day-close-summaries"));
    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    const { runSchemaMigrations, makeSqlJsAdapter } = await import("@/lib/db/schema-migrations");
    await runSchemaMigrations(makeSqlJsAdapter(db));
    core.__setDatabaseForTesting(db);
  });

  const sale = (id: string, when: string, total: number, method = "cash", details: string | null = null, change = 0, store = "store-a") =>
    db.run(
      `INSERT INTO sales (id, transaction_number, store_id, user_id, payment_method, payment_details, total_amount, subtotal, change_given, transaction_date, _deleted)
       VALUES (?, ?, ?, 'u1', ?, ?, ?, ?, ?, ?, 0)`,
      [id, `TXN-${id}`, store, method, details, total, total, change, when],
    );
  const expense = (id: string, date: string, amount: number, method: string | null) =>
    db.run(`INSERT INTO expenses (id, date, amount, category, payment_method, store_id, _deleted) VALUES (?, ?, ?, 'Fuel', ?, 'store-a', 0)`, [id, date, amount, method]);

  beforeEach(() => {
    db.run("DELETE FROM sales; DELETE FROM returns; DELETE FROM expenses;");
    core.setActiveStoreId("store-a");
  });

  it("gives every day in the period a row, newest first, quiet days included", async () => {
    sale("1", at(15, 9), 1000);
    sale("2", at(15, 15), 500, "card");
    sale("3", at(15, 16), 1000, "mixed", JSON.stringify({ splits: [{ method: "cash", amount: 800 }, { method: "transfer", amount: 300 }] }), 100);
    sale("4", at(12), 400, "credit");
    sale("5", at(12), 9999, "cash", null, 0, "store-b");
    db.run(`INSERT INTO returns (id, sale_id, user_id, total_refunded, created_at, store_id, _deleted) VALUES ('r1', '4', 'u1', 150, ?, 'store-a', 0)`, [at(13)]);
    expense("e1", "2026-12-15", 200, "cash");
    expense("e2", "2026-12-15", 999, "transfer");
    expense("e3", "2026-12-14", 50, null);

    const days = await getDayCloseSummaries(FROM, TO);
    expect(days.map((d) => d.day)).toEqual(["2026-12-15", "2026-12-14", "2026-12-13", "2026-12-12"]);
    expect(days[0]).toEqual({
      day: "2026-12-15", transactions: 3, totalSales: 2500, cash: 1700, transfer: 300, card: 500, credit: 0, refunds: 0, paidOut: 200,
    });
    expect(days[1]).toMatchObject({ transactions: 0, totalSales: 0, paidOut: 50 });
    expect(days[2]).toMatchObject({ transactions: 0, refunds: 150 });
    expect(days[3]).toMatchObject({ transactions: 1, credit: 400, cash: 0 });
  });

  it("returns only active days when the period is too long to list day by day", async () => {
    sale("1", at(15), 100);
    const days = await getDayCloseSummaries(new Date(2026, 0, 1).toISOString(), TO);
    expect(days.map((d) => d.day)).toEqual(["2026-12-15"]);
  });

  it("returns quiet days with zeros when nothing happened at all", async () => {
    const days = await getDayCloseSummaries(FROM, TO);
    expect(days).toHaveLength(4);
    expect(days.every((d) => d.transactions === 0 && d.totalSales === 0)).toBe(true);
  });
});
