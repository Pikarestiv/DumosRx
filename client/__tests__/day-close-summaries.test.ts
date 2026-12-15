import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import initSqlJs, { type Database } from "sql.js";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));

const at = (day: number, hour = 10) => new Date(2026, 11, day, hour).toISOString();
const FROM = new Date(2026, 11, 10).toISOString();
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

  const sale = (id: string, when: string, total: number, user: string, method = "cash", details: string | null = null, change = 0, store = "store-a") =>
    db.run(
      `INSERT INTO sales (id, transaction_number, store_id, user_id, payment_method, payment_details, total_amount, subtotal, change_given, transaction_date, _deleted)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
      [id, `TXN-${id}`, store, user, method, details, total, total, change, when],
    );

  beforeEach(() => {
    db.run("DELETE FROM sales; DELETE FROM returns; DELETE FROM users;");
    core.setActiveStoreId("store-a");
    db.run(`INSERT INTO users (id, first_name, last_name, username, store_id, _deleted) VALUES
      ('u1', 'Ada', 'Obi', 'ada', 'store-a', 0), ('u2', 'Bola', 'Ade', 'bola', 'store-a', 0)`);
  });

  it("gives one row per day with sales or refunds, newest first, with who sold", async () => {
    sale("1", at(15, 9), 1000, "u1");
    sale("2", at(15, 15), 500, "u2", "card");
    sale("3", at(15, 16), 1000, "u1", "mixed", JSON.stringify({ splits: [{ method: "cash", amount: 800 }, { method: "transfer", amount: 300 }] }), 100);
    sale("4", at(12), 200, "u2");
    sale("5", at(12), 9999, "u2", "cash", null, 0, "store-b");
    sale("6", at(1), 9999, "u2");
    db.run(`INSERT INTO returns (id, sale_id, user_id, total_refunded, created_at, store_id, _deleted) VALUES ('r1', '4', 'u1', 150, ?, 'store-a', 0)`, [at(13)]);

    const days = await getDayCloseSummaries(FROM, TO);
    expect(days).toEqual([
      { day: "2026-12-15", transactions: 3, totalSales: 2500, cashTaken: 1700, refunds: 0, staff: ["Ada Obi", "Bola Ade"] },
      { day: "2026-12-13", transactions: 0, totalSales: 0, cashTaken: 0, refunds: 150, staff: [] },
      { day: "2026-12-12", transactions: 1, totalSales: 200, cashTaken: 200, refunds: 0, staff: ["Bola Ade"] },
    ]);
  });

  it("returns nothing for a period with no activity", async () => {
    expect(await getDayCloseSummaries(FROM, TO)).toEqual([]);
  });
});
