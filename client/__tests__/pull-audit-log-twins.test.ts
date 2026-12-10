import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import initSqlJs, { type Database } from "sql.js";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));

describe("removeNumericIdAuditLogTwins", () => {
  let db: Database;
  let core: typeof import("@/lib/db/core");
  let removeTwins: typeof import("@/lib/db/sync-engine/pull-audit-log-twins").removeNumericIdAuditLogTwins;

  const entry = { user_id: "u-1", action: "SALE_CREATED", table_name: "sales", record_id: "s-1", created_at: "2026-12-01 10:00:00" };

  const seed = (id: string, overrides: Record<string, unknown> = {}, synced = 1) => {
    const row = { ...entry, ...overrides };
    db.run(
      `INSERT INTO audit_logs (id, user_id, action, table_name, record_id, created_at, _synced) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [id, row.user_id as string, row.action as string, row.table_name as string, row.record_id as string, row.created_at as string, synced],
    );
  };

  const ids = async () => (await core.query<{ id: string }>("SELECT id FROM audit_logs ORDER BY id")).map((r) => r.id);

  beforeAll(async () => {
    core = await import("@/lib/db/core");
    ({ removeNumericIdAuditLogTwins: removeTwins } = await import("@/lib/db/sync-engine/pull-audit-log-twins"));
    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    core.__setDatabaseForTesting(db);
  });

  beforeEach(() => db.run("DELETE FROM audit_logs"));

  it("drops the numeric-id copy of an entry that now arrives under its client uuid", async () => {
    seed("4821");
    await removeTwins("uuid-1", entry);
    expect(await ids()).toEqual([]);
  });

  it("leaves a numeric-id row that describes a different entry", async () => {
    seed("4821", { record_id: "s-2" });
    await removeTwins("uuid-1", entry);
    expect(await ids()).toEqual(["4821"]);
  });

  it("leaves unsynced rows and uuid-id rows alone", async () => {
    seed("4821", {}, 0);
    seed("uuid-2");
    await removeTwins("uuid-1", entry);
    expect(await ids()).toEqual(["4821", "uuid-2"]);
  });

  it("does nothing when the arriving id is itself numeric", async () => {
    seed("4821");
    await removeTwins("4822", entry);
    expect(await ids()).toEqual(["4821"]);
  });
});
