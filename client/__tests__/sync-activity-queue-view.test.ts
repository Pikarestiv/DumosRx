import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import initSqlJs, { type Database } from "sql.js";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
  del: vi.fn(() => Promise.resolve(undefined)),
}));

const FK_ERROR =
  "[REPORTED] SQLSTATE[23000]: Integrity constraint violation: 1451 Cannot delete or update a parent row: a foreign key constraint fails (`dumosrx`.`stock_movements`)";

describe("sync activity: what this device still has to send", () => {
  let db: Database;
  let core: typeof import("@/lib/db/core");
  let readSyncActivity: typeof import("@/lib/db/queries/sync-activity").readSyncActivity;
  let view: typeof import("@/lib/utils/sync-activity");
  let resetSyncBackoff: typeof import("@/lib/db/sync-queue").resetSyncBackoff;

  beforeAll(async () => {
    core = await import("@/lib/db/core");
    ({ readSyncActivity } = await import("@/lib/db/queries/sync-activity"));
    view = await import("@/lib/utils/sync-activity");
    ({ resetSyncBackoff } = await import("@/lib/db/sync-queue"));
    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    core.__setDatabaseForTesting(db);
  });

  beforeEach(() => {
    db.run("DELETE FROM _sync_queue; DELETE FROM products; DELETE FROM stock_batches; DELETE FROM sales; DELETE FROM feedback;");
    core.setActiveStoreId("store-1");
  });

  const queue = (
    id: number,
    table: string,
    recordId: string,
    retries = 0,
    lastError: string | null = null,
    nextRetryAt: string | null = null,
    operation = "INSERT",
  ) => {
    db.run(
      `INSERT INTO _sync_queue (id, table_name, record_id, operation, payload, retry_count, last_error, next_retry_at, created_at)
       VALUES (?, ?, ?, ?, '{}', ?, ?, ?, ?)`,
      [id, table, recordId, operation, retries, lastError, nextRetryAt, `2026-12-22T12:00:${String(id % 60).padStart(2, "0")}.000Z`],
    );
  };

  it("names each queued record from local data instead of a bare table and id", async () => {
    db.run("INSERT INTO products (id, name) VALUES ('p1', 'Paracetamol 500mg')");
    db.run("INSERT INTO stock_batches (id, product_id, batch_number) VALUES ('b1', 'p1', 'Opening Stock')");
    db.run("INSERT INTO sales (id, transaction_number, subtotal, total_amount) VALUES ('s1', 'TXN-0042', 10, 10)");
    queue(1, "products", "p1");
    queue(2, "stock_batches", "b1", 0, null, null, "DELETE");
    queue(3, "sales", "s1");
    queue(4, "expenses", "9f3c2a1b-0000-4000-8000-000000000000");

    const { rows } = await readSyncActivity();
    const labels = rows.map((row) => view.toSyncActivityItem(row, false).label);

    expect(labels).toEqual([
      "Product: Paracetamol 500mg",
      "Stock Batch: Paracetamol 500mg · Opening Stock",
      "Sale #TXN-0042",
      "Expense 9f3c2a1b",
    ]);
  });

  it("counts pending, retrying and stuck across the whole queue and leaves crash reports out", async () => {
    db.run("INSERT INTO feedback (id, type, content, fingerprint) VALUES ('f1', 'bug', 'crash', 'fp')");
    queue(1, "sales", "a");
    queue(2, "sales", "b", 2, "timeout", "2099-01-01T00:00:00.000Z");
    queue(3, "sales", "c", 5, FK_ERROR);
    queue(4, "feedback", "f1", 0);

    const { counts, rows } = await readSyncActivity(new Date("2026-12-23T00:00:00.000Z"));

    expect(counts).toEqual({ total: 3, pending: 1, retrying: 1, stuck: 1, duePending: 1, dueRetrying: 0 });
    expect(rows.map((row) => row.record_id)).toEqual(["c", "b", "a"]);
  });

  it("returns at most 50 rows while still counting all of them", async () => {
    for (let i = 1; i <= 60; i++) queue(i, "sales", `r${i}`);

    const snapshot = await readSyncActivity();

    expect(snapshot.rows).toHaveLength(50);
    expect(snapshot.counts.total).toBe(60);
  });

  it("marks a constraint refusal past the retry limit as blocked, not retryable, in plain words", () => {
    const item = view.toSyncActivityItem(
      { id: 1, table_name: "stock_batches", record_id: "b1", operation: "DELETE", created_at: null, retry_count: 24, next_retry_at: null, last_error: FK_ERROR, record_name: null },
      false,
    );

    expect(item).toMatchObject({ status: "stuck", blocked: true, retryable: false });
    expect(item.error).toBe("The cloud refused to save this change because it conflicts with data already stored there.");
    expect(item.error).not.toMatch(/SQLSTATE|dumosrx|constraint/i);
  });

  it("keeps a stuck item with an unrecognised failure retryable", () => {
    const item = view.toSyncActivityItem(
      { id: 1, table_name: "sales", record_id: "s1", operation: "INSERT", created_at: null, retry_count: 7, next_retry_at: null, last_error: "Failed to fetch", record_name: "T1" },
      false,
    );

    expect(item).toMatchObject({ status: "stuck", blocked: false, retryable: true });
    expect(item.error).toBe("The last attempt did not get through. It will try again automatically.");
  });

  it("shows an item as syncing only while a sync runs and its backoff has passed", () => {
    const now = Date.parse("2026-12-23T00:00:00.000Z");
    const base = { id: 1, table_name: "sales", record_id: "s1", operation: "INSERT", created_at: null, last_error: null, record_name: null };

    expect(view.toSyncActivityItem({ ...base, retry_count: 0, next_retry_at: null }, true, now).status).toBe("syncing");
    expect(view.toSyncActivityItem({ ...base, retry_count: 0, next_retry_at: null }, false, now).status).toBe("pending");
    expect(view.toSyncActivityItem({ ...base, retry_count: 2, next_retry_at: "2026-12-23T01:00:00.000Z" }, true, now).status).toBe("retrying");
    expect(view.toSyncActivityItem({ ...base, retry_count: 0, next_retry_at: null }, false, now).retryable).toBe(false);
  });

  it("has no message for an item that has never failed, and handles an empty error", () => {
    expect(view.friendlySyncError(null)).toBeNull();
    expect(view.friendlySyncError("")).toBeNull();
    expect(view.friendlySyncError("[REPORTED] sync_throttled")).toMatch(/plan limits/);
  });

  it("groups items by table in first-seen order", () => {
    const base = { created_at: null, retry_count: 0, next_retry_at: null, last_error: null, record_name: null, operation: "INSERT" };
    const items = [
      { ...base, id: 1, table_name: "sales", record_id: "a" },
      { ...base, id: 2, table_name: "products", record_id: "b" },
      { ...base, id: 3, table_name: "sales", record_id: "c" },
    ].map((row) => view.toSyncActivityItem(row, false));

    const groups = view.groupSyncActivity(items);

    expect(groups.map((g) => [g.title, g.items.map((i) => i.recordId)])).toEqual([
      ["Sale", ["a", "c"]],
      ["Product", ["b"]],
    ]);
    expect(view.groupSyncActivity([])).toEqual([]);
  });

  it("Retry now clears the backoff of that record only", async () => {
    queue(1, "sales", "a", 6, "Failed to fetch", "2099-01-01T00:00:00.000Z");
    queue(2, "sales", "b", 6, "Failed to fetch", "2099-01-01T00:00:00.000Z");

    await resetSyncBackoff("sales", "a");

    const rows = db.exec("SELECT record_id, retry_count, next_retry_at, last_error FROM _sync_queue ORDER BY id")[0].values;
    expect(rows).toEqual([
      ["a", 0, null, null],
      ["b", 6, "2099-01-01T00:00:00.000Z", "Failed to fetch"],
    ]);
  });
});
