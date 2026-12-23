import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import initSqlJs, { type Database } from "sql.js";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
  del: vi.fn(() => Promise.resolve(undefined)),
}));

const FK = "SQLSTATE[23000]: Integrity constraint violation: 1451 Cannot delete or update a parent row";

describe("sync activity queries on the local queue", () => {
  let db: Database;
  let core: typeof import("@/lib/db/core");
  let queries: typeof import("@/lib/db/queries/sync-activity");
  let queue: typeof import("@/lib/db/sync-queue");
  let buildStuckCards: typeof import("@/lib/utils/sync-activity").buildStuckCards;

  beforeAll(async () => {
    core = await import("@/lib/db/core");
    queries = await import("@/lib/db/queries/sync-activity");
    queue = await import("@/lib/db/sync-queue");
    ({ buildStuckCards } = await import("@/lib/utils/sync-activity"));
    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    core.__setDatabaseForTesting(db);
  });

  beforeEach(() => {
    db.run(`DELETE FROM _sync_queue; DELETE FROM products; DELETE FROM stock_batches; DELETE FROM sales;
            DELETE FROM sale_items; DELETE FROM stock_movements; DELETE FROM feedback; DELETE FROM users;`);
    core.setActiveStoreId(null);
  });

  let nextId = 1;
  const enqueue = (table: string, recordId: string, opts: { op?: string; error?: string | null; retries?: number; createdAt?: string } = {}) =>
    db.run(
      `INSERT INTO _sync_queue (id, table_name, record_id, operation, payload, retry_count, last_error, created_at)
       VALUES (?, ?, ?, ?, '{}', ?, ?, ?)`,
      [nextId++, table, recordId, opts.op ?? "INSERT", opts.retries ?? 0, opts.error ?? null, opts.createdAt ?? "2026-12-23T09:00:00.000Z"],
    );

  const queueSale = (id: string, total: number) => {
    db.run("INSERT INTO sales (id, transaction_number, subtotal, total_amount) VALUES (?, ?, ?, ?)", [id, `T-${id}`, total, total]);
    db.run("INSERT INTO products (id, name) VALUES (?, 'Item')", [`p-${id}`]);
    db.run("INSERT INTO stock_batches (id, product_id, batch_number) VALUES (?, ?, 'B1')", [`b-${id}`, `p-${id}`]);
    db.run("INSERT INTO sale_items (id, sale_id, product_id, quantity, unit_price, total_price) VALUES (?, ?, ?, 1, ?, ?)", [`si-${id}`, id, `p-${id}`, total, total]);
    db.run(
      "INSERT INTO stock_movements (id, stock_batch_id, product_id, movement_type, quantity, reference_id, reference_type) VALUES (?, ?, ?, 'sale', -1, ?, 'sale')",
      [`m-${id}`, `b-${id}`, `p-${id}`, id],
    );
    enqueue("sales", id);
    enqueue("sale_items", `si-${id}`);
    enqueue("stock_movements", `m-${id}`);
    enqueue("stock_batches", `b-${id}`, { op: "UPDATE" });
    enqueue("audit_logs", `a-${id}`);
  };

  it("counts a sale and everything it wrote as one change", async () => {
    queueSale("s1", 4200);
    const summary = await queries.readSyncSummary();
    expect(summary.visible).toBe(1);
    expect(summary.queued).toBe(5);
  });

  it("still counts a sale's item on its own once the sale itself has gone", async () => {
    queueSale("s1", 4200);
    db.run("DELETE FROM _sync_queue WHERE table_name = 'sales'");
    expect((await queries.readSyncSummary()).visible).toBe(3);
  });

  it("counts a batch edit on its own unless a queued sale's queued movement touched it", async () => {
    queueSale("s1", 4200);
    db.run("INSERT INTO stock_batches (id, product_id, batch_number) VALUES ('b-free', 'p-s1', 'B2')");
    enqueue("stock_batches", "b-free", { op: "UPDATE" });
    db.run(
      "INSERT INTO stock_movements (id, stock_batch_id, product_id, movement_type, quantity, reference_id, reference_type) VALUES ('m-old', 'b-free', 'p-s1', 'sale', -1, 's-synced', 'sale')",
    );

    expect((await queries.readSyncSummary()).visible).toBe(2);
  });

  it("finds sale-touched batches through the queued movements only, never by scanning stock_movements", async () => {
    const { VISIBLE_CHANGE_SQL } = await import("@/lib/db/queries/sync-activity-sql");
    db.run("CREATE INDEX IF NOT EXISTS idx_stock_movements_stock_batch_id ON stock_movements(stock_batch_id)");
    db.run("CREATE INDEX IF NOT EXISTS idx_stock_movements_reference_id ON stock_movements(reference_id)");

    const plan = db
      .exec(`EXPLAIN QUERY PLAN SELECT SUM(CASE WHEN ${VISIBLE_CHANGE_SQL} THEN 1 ELSE 0 END) FROM _sync_queue q`)[0]
      .values.map((row) => String(row[3]));
    const movementSteps = plan.filter((step) => /\bm\b|stock_movements/.test(step));

    expect(movementSteps.length).toBeGreaterThan(0);
    expect(movementSteps.filter((step) => !/^SEARCH m USING INDEX sqlite_autoindex_stock_movements_1 \(id=\?\)$/.test(step))).toEqual([]);
  });

  it("leaves automatic crash reports out of every count", async () => {
    db.run("INSERT INTO feedback (id, type, content, fingerprint) VALUES ('f1', 'bug', 'crash', 'fp')");
    enqueue("feedback", "f1");
    expect(await queries.readSyncSummary()).toMatchObject({ visible: 0, queued: 0 });
  });

  it("makes the five refused batch deletions one Needs you card", async () => {
    for (let i = 1; i <= 5; i++) {
      db.run("INSERT INTO products (id, name) VALUES (?, ?)", [`p${i}`, `test product ${i}`]);
      db.run("INSERT INTO stock_batches (id, product_id, batch_number) VALUES (?, ?, 'Opening Stock')", [`b${i}`, `p${i}`]);
      enqueue("stock_batches", `b${i}`, { op: "DELETE", error: `[REPORTED] ${FK}`, retries: 24, createdAt: "2026-12-22T12:46:25.000Z" });
    }
    queueSale("s1", 1850);

    const summary = await queries.readSyncSummary();
    const cards = buildStuckCards(summary.failures, () => "1 day ago");

    expect(summary.visible).toBe(6);
    expect(cards.map((c) => c.title)).toEqual(["5 deleted stock batches weren't accepted"]);
    const rows = await queries.readFailureRows("stock_batches", "DELETE", cards[0].errors);
    expect(rows.map((r) => r.record_name)).toEqual([1, 2, 3, 4, 5].map((i) => `test product ${i} · Opening Stock`));
  });

  it("lists waiting changes oldest first, failed ones after, with sale amount, items and cashier", async () => {
    db.run("INSERT INTO users (id, first_name, username) VALUES ('u1', 'Ada', 'ada')");
    queueSale("s2", 1850);
    db.run("UPDATE sales SET user_id = 'u1' WHERE id = 's2'");
    db.run("INSERT INTO products (id, name) VALUES ('px', 'Dettol')");
    enqueue("products", "px", { op: "UPDATE", error: "Failed to fetch", retries: 1, createdAt: "2026-12-23T08:00:00.000Z" });

    const rows = await queries.readQueuedChanges();

    expect(rows.map((r) => r.table_name)).toEqual(["sales", "products"]);
    expect(rows[0]).toMatchObject({ amount: 1850, item_count: 1, staff_name: "Ada" });
  });

  it("totals types with COUNT and SUM over the whole queue, not the 50 loaded rows", async () => {
    for (let i = 0; i < 60; i++) {
      db.run("INSERT INTO sales (id, transaction_number, subtotal, total_amount) VALUES (?, ?, 100, 100)", [`x${i}`, `T${i}`]);
      enqueue("sales", `x${i}`);
    }
    expect((await queries.readQueuedChanges()).length).toBe(50);
    expect(await queries.readTypeGroups()).toEqual([
      { table_name: "sales", operation: "INSERT", count: 60, amount: 6000, oldest: "2026-12-23T09:00:00.000Z" },
    ]);
  });

  it("names just-synced records from local data", async () => {
    db.run("INSERT INTO products (id, name) VALUES ('p9', 'zinc tablets')");
    expect(await queries.readRecordDetails([{ table_name: "products", record_id: "p9" }])).toMatchObject([{ record_name: "zinc tablets" }]);
    expect(await queries.readRecordDetails([])).toEqual([]);
  });

  describe("a change the cloud refused for good is not resent by automatic sync", () => {
    const pendingIds = async (manual: boolean) => (await queue.getPendingSyncItems(manual)).map((r) => r.record_id);

    it("parks it after a permanent refusal, but a manual Sync now still sends it", async () => {
      enqueue("stock_batches", "b1", { op: "DELETE" });
      const [[id]] = db.exec("SELECT id FROM _sync_queue")[0].values as [[number]];

      await queue.recordSyncFailure(id, FK);

      expect(await pendingIds(false)).toEqual([]);
      expect(await pendingIds(true)).toEqual(["b1"]);
    });

    it("keeps the normal backoff for a failure that may pass", async () => {
      enqueue("sales", "s1");
      const [[id]] = db.exec("SELECT id FROM _sync_queue")[0].values as [[number]];
      await queue.recordSyncFailure(id, "Failed to fetch");
      const [[nextRetry]] = db.exec("SELECT next_retry_at FROM _sync_queue")[0].values as [[string]];
      expect(nextRetry).not.toBe(queue.PARKED_RETRY_AT);
      expect(Date.parse(nextRetry) - Date.now()).toBeLessThanOrEqual(60_000);
    });

    it.each([
      ["a child row sent before its parent reached the cloud", "SQLSTATE[23000]: Integrity constraint violation: 1452 Cannot add or update a child row: a foreign key constraint fails"],
      ["a forbidden refusal an owner session can still accept (A-165)", "[REPORTED] forbidden"],
    ])("keeps retrying automatically after %s", async (_label, reason) => {
      enqueue("sale_items", "si1");
      const [[id]] = db.exec("SELECT id FROM _sync_queue")[0].values as [[number]];
      await queue.recordSyncFailure(id, reason);
      const [[nextRetry]] = db.exec("SELECT next_retry_at FROM _sync_queue")[0].values as [[string]];
      expect(nextRetry).not.toBe(queue.PARKED_RETRY_AT);
      expect(Date.parse(nextRetry) - Date.now()).toBeLessThanOrEqual(60_000);
    });

    it("sends it again once the record changes", async () => {
      db.run("INSERT INTO products (id, name) VALUES ('p1', 'x')");
      enqueue("products", "p1", { op: "UPDATE" });
      const [[id]] = db.exec("SELECT id FROM _sync_queue")[0].values as [[number]];
      await queue.recordSyncFailure(id, `[REPORTED] ${FK}`);
      expect(await pendingIds(false)).toEqual([]);

      await queue.addToSyncQueue("products", "p1", "UPDATE", { name: "y" });

      expect(await pendingIds(false)).toEqual(["p1"]);
    });
  });
});
