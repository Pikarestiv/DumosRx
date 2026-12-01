import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import initSqlJs, { type Database } from "sql.js";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));

describe("deferred stock deltas of a store the pull round does not serve (A-434)", () => {
  let db: Database;
  let deltas: typeof import("@/lib/db/sync-engine/deferred-stock-deltas");
  let roundEnd: typeof import("@/lib/db/sync-engine/pull-round-end");

  const scalar = (sql: string): unknown => {
    const res = db.exec(sql);
    return res.length ? res[0].values[0][0] : undefined;
  };

  beforeAll(async () => {
    const core = await import("@/lib/db/core");
    deltas = await import("@/lib/db/sync-engine/deferred-stock-deltas");
    roundEnd = await import("@/lib/db/sync-engine/pull-round-end");

    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const SQL = await initSqlJs({
      locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm"),
    });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    db.run(`ALTER TABLE stock_movements ADD COLUMN store_id TEXT`);
    core.__setDatabaseForTesting(db);
  });

  beforeEach(() => {
    db.run(
      `DELETE FROM _pending_stock_deltas; DELETE FROM stock_movements; DELETE FROM stock_batches; DELETE FROM _sync_state;`,
    );
    db.run(
      `INSERT INTO _sync_state (store_id, table_name, last_synced_at) VALUES ('nest', 'stock_batches', '2026-12-01T16:15:00Z')`,
    );
  });

  const deferAt = async (movementId: string, storeId: string | null, attempts: number) => {
    db.run(
      `INSERT INTO stock_movements (id, stock_batch_id, product_id, movement_type, quantity, _deleted, store_id)
       VALUES (?, 'absent-batch', 'p1', 'purchase', 5, 0, ?)`,
      [movementId, storeId],
    );
    await deltas.recordDeferredStockDelta(movementId, "absent-batch", 5);
    db.run(`UPDATE _pending_stock_deltas SET attempts = ? WHERE movement_id = ?`, [attempts, movementId]);
  };

  const attemptsOf = (movementId: string) =>
    scalar(`SELECT attempts FROM _pending_stock_deltas WHERE movement_id = '${movementId}'`);

  it("leaves another store's delta pending, uncounted and unreported, and does not rewind the served store's window", async () => {
    await deferAt("other-store-movement", "sibling", 9);

    const unresolved: import("@/lib/db/sync-engine/deferred-stock-deltas").DeferredStockDelta[] = [];
    await roundEnd.finishPullRound("nest", null, null, unresolved, []);

    expect(unresolved).toEqual([]);
    expect(attemptsOf("other-store-movement")).toBe(9);
    expect(scalar(`SELECT last_synced_at FROM _sync_state WHERE store_id = 'nest' AND table_name = 'stock_batches'`)).toBe(
      "2026-12-01T16:15:00Z",
    );
  });

  it("still counts, reports and rewinds for the served store's own delta", async () => {
    await deferAt("own-movement", "nest", 9);

    const unresolved: import("@/lib/db/sync-engine/deferred-stock-deltas").DeferredStockDelta[] = [];
    await roundEnd.finishPullRound("nest", null, null, unresolved, []);

    expect(unresolved.map((d) => d.movement_id)).toEqual(["own-movement"]);
    expect(attemptsOf("own-movement")).toBe(10);
    expect(scalar(`SELECT last_synced_at FROM _sync_state WHERE store_id = 'nest' AND table_name = 'stock_batches'`)).toBeNull();
  });

  it("treats a movement with no store_id, or a round of unknown store, as in scope", async () => {
    await deferAt("legacy-movement", null, 9);
    await deferAt("sibling-movement", "sibling", 9);

    const scoped = await deltas.applyDeferredStockDeltas({ storeId: "nest" });

    expect(scoped.map((d) => d.movement_id)).toEqual(["legacy-movement"]);
    expect(attemptsOf("sibling-movement")).toBe(9);

    const storeless = await deltas.applyDeferredStockDeltas({ storeId: "" });

    expect(storeless.map((d) => d.movement_id)).toEqual(["sibling-movement"]);
    expect(attemptsOf("legacy-movement")).toBe(11);
  });

  it("settles another store's delta once its batch is on the device", async () => {
    await deferAt("other-store-movement", "sibling", 40);
    db.run(`INSERT INTO stock_batches (id, product_id, quantity, batch_number) VALUES ('absent-batch', 'p1', 0, 'B1')`);

    await deltas.applyDeferredStockDeltas({ storeId: "nest" });

    expect(scalar(`SELECT quantity FROM stock_batches WHERE id = 'absent-batch'`)).toBe(5);
    expect(attemptsOf("other-store-movement")).toBeUndefined();
  });
});
