import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import initSqlJs, { type Database } from "sql.js";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));

vi.mock("@/lib/api/client", () => ({ apiClient: { pushChanges: vi.fn() } }));
vi.mock("sonner", () => ({ toast: { warning: vi.fn() } }));

describe("a sale the cloud refuses permission_denied stays on the device as unsent", () => {
  let db: Database;
  let pushChanges: typeof import("@/lib/db/sync-engine/push").pushChanges;
  let getUnsyncedSummary: typeof import("@/lib/db/queries/unsynced-summary").getUnsyncedSummary;
  let readSyncSummary: typeof import("@/lib/db/queries/sync-activity").readSyncSummary;
  let buildStuckCards: typeof import("@/lib/utils/sync-activity").buildStuckCards;
  let apiClient: { pushChanges: ReturnType<typeof vi.fn> };

  const one = (sql: string) => db.exec(sql)[0]?.values[0]?.[0];

  function queueSaleWithLine() {
    db.run("INSERT INTO sales (id, transaction_number, subtotal, total_amount, store_id, _synced) VALUES ('s1', 'TXN-1', 1500, 1500, 'old-shop', 0)");
    db.run("INSERT INTO sale_items (id, sale_id, product_id, quantity, unit_price, total_price, _synced) VALUES ('s1-line', 's1', 'p1', 1, 1500, 1500, 0)");
    db.run(
      `INSERT INTO _sync_queue (id, table_name, record_id, operation, payload, created_at) VALUES
        (1, 'sales', 's1', 'INSERT', '{"id":"s1","store_id":"old-shop"}', '2026-12-29T00:00:00Z'),
        (2, 'sale_items', 's1-line', 'INSERT', '{"id":"s1-line","sale_id":"s1"}', '2026-12-29T00:00:01Z')`,
    );
  }

  const refuseBoth = () =>
    apiClient.pushChanges.mockResolvedValueOnce({
      success: true,
      processed: 0,
      failed: [
        { id: 1, table_name: "sales", record_id: "s1", reason: "permission_denied" },
        { id: 2, table_name: "sale_items", record_id: "s1-line", reason: "permission_denied" },
      ],
    });

  beforeAll(async () => {
    const core = await import("@/lib/db/core");
    ({ pushChanges } = await import("@/lib/db/sync-engine/push"));
    ({ getUnsyncedSummary } = await import("@/lib/db/queries/unsynced-summary"));
    ({ readSyncSummary } = await import("@/lib/db/queries/sync-activity"));
    ({ buildStuckCards } = await import("@/lib/utils/sync-activity"));
    ({ apiClient } = (await import("@/lib/api/client")) as unknown as { apiClient: { pushChanges: ReturnType<typeof vi.fn> } });
    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    const { runSchemaMigrations, makeSqlJsAdapter } = await import("@/lib/db/schema-migrations");
    await runSchemaMigrations(makeSqlJsAdapter(db));
    core.__setDatabaseForTesting(db);
  });

  beforeEach(() => {
    db.run("DELETE FROM sales; DELETE FROM sale_items; DELETE FROM _sync_queue; DELETE FROM _sync_conflicts;");
    vi.clearAllMocks();
    vi.spyOn(console, "info").mockImplementation(() => {});
  });

  it("keeps the sale and its line queued and unsynced instead of dropping them", async () => {
    queueSaleWithLine();
    refuseBoth();

    await pushChanges();

    expect(one("SELECT COUNT(*) FROM _sync_queue WHERE record_id IN ('s1', 's1-line')")).toBe(2);
    expect(one("SELECT _synced FROM sales WHERE id = 's1'")).toBe(0);
    expect(one("SELECT _synced FROM sale_items WHERE id = 's1-line'")).toBe(0);
    expect(await getUnsyncedSummary()).toMatchObject({ sales: 1, salesTotal: 1500 });
  });

  it("does not resend the refused sale on the next automatic push, only when someone syncs by hand", async () => {
    queueSaleWithLine();
    refuseBoth();
    await pushChanges();

    const sentRecordIds = () =>
      apiClient.pushChanges.mock.calls.slice(1).flatMap(([body]) => (body as { changes: { record_id: string }[] }).changes.map((c) => c.record_id));

    apiClient.pushChanges.mockResolvedValue({ success: true, processed: 0, failed: [] });
    await pushChanges(false);
    expect(sentRecordIds()).toEqual([]);

    await pushChanges(true);
    expect(sentRecordIds()).toEqual(expect.arrayContaining(["s1", "s1-line"]));
  });

  it("shows the refused sale in sync activity as stuck, naming the other account", async () => {
    queueSaleWithLine();
    refuseBoth();
    await pushChanges();

    const cards = buildStuckCards((await readSyncSummary()).failures, () => "today");

    expect(cards).toEqual([
      expect.objectContaining({
        tableName: "sales",
        count: 1,
        title: "1 new sale wasn't allowed",
        body: expect.stringContaining("doesn't own its store"),
      }),
    ]);
  });
});
