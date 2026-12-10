import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import initSqlJs, { type Database } from "sql.js";
import { activityKind, type ActivityKind } from "@/lib/activity-kinds";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));

describe("activity log action-type filter", () => {
  let db: Database;
  let getActivityLog: typeof import("@/lib/db/queries/activity-log").getActivityLog;

  beforeAll(async () => {
    const core = await import("@/lib/db/core");
    getActivityLog = (await import("@/lib/db/queries/activity-log")).getActivityLog;
    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    core.__setDatabaseForTesting(db);
    core.setActiveStoreId("store-a");
  });

  beforeEach(() => {
    db.run(`DELETE FROM audit_logs;`);
    db.run(`INSERT INTO audit_logs (id, action, table_name, record_id, store_id, created_at) VALUES
      ('sale', 'INSERT', 'sales', 's1', 'store-a', '2026-12-10T10:00:00Z'),
      ('stock', 'STOCK_ADJUSTMENT', 'stock_batches', 'b1', 'store-a', '2026-12-10T09:00:00Z'),
      ('settings', 'UPDATE', 'stores', 'store-a', 'store-a', '2026-12-10T08:00:00Z'),
      ('login', 'LOGIN', 'users', 'u1', 'store-a', '2026-12-10T07:00:00Z'),
      ('pin', 'pin_changed', 'users', 'u1', 'store-a', '2026-12-10T06:30:00Z'),
      ('staff', 'UPDATE', 'users', 'u2', 'store-a', '2026-12-10T06:00:00Z'),
      ('customer', 'INSERT', 'customers', 'c1', 'store-a', '2026-12-10T05:00:00Z'),
      ('untabled', 'SOMETHING', NULL, NULL, 'store-a', '2026-12-10T04:00:00Z'),
      ('other-branch-sale', 'INSERT', 'sales', 's9', 'store-b', '2026-12-10T10:00:00Z')`);
  });

  it.each<[ActivityKind, string[]]>([
    ["sale", ["sale"]],
    ["stock", ["stock"]],
    ["settings", ["settings", "staff"]],
    ["signin", ["login", "pin"]],
    ["other", ["customer", "untabled"]],
  ])("returns only %s rows from this branch, and the SQL agrees with activityKind()", async (kind, ids) => {
    const { rows, total } = await getActivityLog({ kind });

    expect(rows.map((r) => r.id)).toEqual(ids);
    expect(total).toBe(ids.length);
    expect(rows.every((r) => activityKind(r) === kind)).toBe(true);
  });

  it("returns every kind when no kind is chosen", async () => {
    expect((await getActivityLog({})).total).toBe(8);
  });
});
