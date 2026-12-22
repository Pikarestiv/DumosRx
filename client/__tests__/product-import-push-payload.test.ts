import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import initSqlJs, { type Database } from "sql.js";
import type { SyncQueueItem } from "@/lib/types/sync";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));

describe("product import sync push payload", () => {
  let db: Database;
  let core: typeof import("@/lib/db/core");
  let importProductRows: typeof import("@/lib/db/queries/product-import").importProductRows;
  let mapBatchPayloads: typeof import("@/lib/db/sync-engine/push-request").mapBatchPayloads;
  let filterPushableChanges: typeof import("@/lib/db/sync-engine/push-request").filterPushableChanges;

  beforeAll(async () => {
    core = await import("@/lib/db/core");
    ({ importProductRows } = await import("@/lib/db/queries/product-import"));
    ({ mapBatchPayloads, filterPushableChanges } = await import("@/lib/db/sync-engine/push-request"));

    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const SQL = await initSqlJs({
      locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm"),
    });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    core.__setDatabaseForTesting(db);
  });

  beforeEach(() => {
    db.run(`
      DELETE FROM products; DELETE FROM categories; DELETE FROM suppliers;
      DELETE FROM stock_batches; DELETE FROM stock_movements; DELETE FROM _sync_queue;
    `);
  });

  it("queues unique (product_id, batch_number) pairs and links every movement to a pushed batch", async () => {
    await importProductRows([
      { name: "Panadol Extra", category: "Analgesics", sellingPrice: 1000, quantity: 10, expiryDate: "2028-01-01" },
      { name: "Panadol Extra", category: "Analgesics", sellingPrice: 1000, quantity: 5, expiryDate: "2029-01-01" },
      { name: "Panadol Extra", category: "Analgesics", sellingPrice: 1000, quantity: 7, expiryDate: "2030-01-01" },
      { name: "Vitamin C", category: "Vitamins", sellingPrice: 500, quantity: 12 },
    ]);

    const queueRows = await core.query<SyncQueueItem>(
      "SELECT id, table_name, record_id, operation, payload, created_at FROM _sync_queue ORDER BY id ASC",
    );
    const mapped = await mapBatchPayloads(queueRows);
    const rejected: { id: number; reason: string }[] = [];
    const pushed = filterPushableChanges(mapped, (id) => [id], rejected);

    expect(rejected).toEqual([]);

    const batchInserts = pushed.filter(
      (c) => c.table_name === "stock_batches" && c.operation === "INSERT",
    );
    expect(batchInserts).toHaveLength(4);

    const seenKeys = new Set<string>();
    const pushedBatchIds = new Set<string>();
    for (const batch of batchInserts) {
      const productId = String(batch.payload.product_id);
      const batchNumber = String(batch.payload.batch_number);
      const key = `${productId}::${batchNumber.trim().toLowerCase()}`;
      expect(seenKeys.has(key)).toBe(false);
      seenKeys.add(key);
      pushedBatchIds.add(String(batch.payload.id));
    }

    const movementInserts = pushed.filter(
      (c) => c.table_name === "stock_movements" && c.operation === "INSERT",
    );
    expect(movementInserts).toHaveLength(4);
    for (const mov of movementInserts) {
      expect(pushedBatchIds.has(String(mov.payload.stock_batch_id))).toBe(true);
    }
  });
});
