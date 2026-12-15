import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import initSqlJs, { type Database } from "sql.js";
import { buildDailySeries, DAILY_SERIES_MAX_DAYS } from "@/lib/utils/daily-sales-series";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));

const localIso = (y: number, m: number, d: number, h = 0, min = 0) =>
  new Date(y, m - 1, d, h, min).toISOString();

describe("buildDailySeries", () => {
  it("gives every day in the range a bar, zero where nothing sold", () => {
    const series = buildDailySeries(localIso(2026, 12, 13), localIso(2026, 12, 15, 23, 59), [
      { day: "2026-12-13", total: 500, transactions: 1 },
      { day: "2026-12-15", total: 1200, transactions: 3 },
    ]);
    expect(series).toEqual([
      { day: "2026-12-13", label: "13/12", total: 500, transactions: 1 },
      { day: "2026-12-14", label: "14/12", total: 0, transactions: 0 },
      { day: "2026-12-15", label: "15/12", total: 1200, transactions: 3 },
    ]);
  });

  it("returns null for a range too long to read day by day", () => {
    const from = localIso(2026, 1, 1);
    const to = localIso(2026, 12, 31);
    expect(buildDailySeries(from, to, [])).toBeNull();
  });

  it("accepts a range of exactly the daily limit", () => {
    const from = new Date(2026, 0, 1);
    const to = new Date(2026, 0, DAILY_SERIES_MAX_DAYS, 23, 59);
    expect(buildDailySeries(from.toISOString(), to.toISOString(), [])).toHaveLength(DAILY_SERIES_MAX_DAYS);
  });

  it("returns null for a reversed or unreadable range instead of looping", () => {
    expect(buildDailySeries(localIso(2026, 12, 15), localIso(2026, 12, 1), [])).toBeNull();
    expect(buildDailySeries("garbage", localIso(2026, 12, 1), [])).toBeNull();
  });
});

describe("getDailySalesTotals", () => {
  let db: Database;
  let core: typeof import("@/lib/db/core");
  let getDailySalesTotals: typeof import("@/lib/db/queries/report-trends").getDailySalesTotals;

  beforeAll(async () => {
    core = await import("@/lib/db/core");
    ({ getDailySalesTotals } = await import("@/lib/db/queries/report-trends"));
    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    const { runSchemaMigrations, makeSqlJsAdapter } = await import("@/lib/db/schema-migrations");
    await runSchemaMigrations(makeSqlJsAdapter(db));
    core.__setDatabaseForTesting(db);
  });

  beforeEach(() => {
    db.run("DELETE FROM sales;");
    core.setActiveStoreId("store-a");
  });

  const insertSale = (id: string, isoDate: string, total: number, extra: Partial<{ store: string; user: string; method: string; deleted: number }> = {}) =>
    db.run(
      `INSERT INTO sales (id, transaction_number, store_id, user_id, payment_method, total_amount, subtotal, transaction_date, _deleted)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, `TXN-${id}`, extra.store ?? "store-a", extra.user ?? "u1", extra.method ?? "cash", total, total, isoDate, extra.deleted ?? 0],
    );

  it("buckets sales by the store's local day, not the UTC day", async () => {
    insertSale("1", localIso(2026, 12, 15, 0, 30), 700);
    insertSale("2", localIso(2026, 12, 15, 18, 0), 300);
    insertSale("3", localIso(2026, 12, 14, 12, 0), 100);

    const rows = await getDailySalesTotals(localIso(2026, 12, 14), localIso(2026, 12, 15, 23, 59));
    expect(rows).toEqual([
      { day: "2026-12-14", total: 100, transactions: 1 },
      { day: "2026-12-15", total: 1000, transactions: 2 },
    ]);
  });

  it("leaves out deleted sales, other stores and anything outside the range", async () => {
    insertSale("1", localIso(2026, 12, 15, 10), 1000);
    insertSale("2", localIso(2026, 12, 15, 10), 9999, { deleted: 1 });
    insertSale("3", localIso(2026, 12, 15, 10), 9999, { store: "store-b" });
    insertSale("4", localIso(2026, 12, 16, 10), 9999);

    const rows = await getDailySalesTotals(localIso(2026, 12, 15), localIso(2026, 12, 15, 23, 59));
    expect(rows).toEqual([{ day: "2026-12-15", total: 1000, transactions: 1 }]);
  });

  it("applies the staff and payment method filters like every other report", async () => {
    insertSale("1", localIso(2026, 12, 15, 10), 1000, { user: "u1", method: "cash" });
    insertSale("2", localIso(2026, 12, 15, 11), 400, { user: "u2", method: "cash" });
    insertSale("3", localIso(2026, 12, 15, 12), 200, { user: "u1", method: "card" });

    const rows = await getDailySalesTotals(localIso(2026, 12, 15), localIso(2026, 12, 15, 23, 59), {
      staffId: "u1",
      paymentMethod: "cash",
    });
    expect(rows).toEqual([{ day: "2026-12-15", total: 1000, transactions: 1 }]);
  });
});
