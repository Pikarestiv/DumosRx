import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import initSqlJs, { type Database } from "sql.js";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));

const STORE_ID = "store-fashion-1";

describe("untracked estimated cost across POS checkout, sync pull, returns, owed backorders, and reports", () => {
  let db: Database;
  let productsQueries: typeof import("@/lib/db/queries/products");
  let writeSaleTransaction: typeof import("@/lib/hooks/pos-sale-writer").writeSaleTransaction;
  let buildNewCartItem: typeof import("@/lib/hooks/use-pos-cart-store").buildNewCartItem;
  let repriceCartFromCatalog: typeof import("@/lib/hooks/use-pos-cart-store").repriceCartFromCatalog;
  let recordReturnDisposition: typeof import("@/lib/db/queries/returns").recordReturnDisposition;
  let applyPulledRecord: typeof import("@/lib/db/sync-engine/pull-apply").applyPulledRecord;
  let getBIMetrics: typeof import("@/lib/db/queries/bi-metrics").getBIMetrics;
  let getDailyCloseData: typeof import("@/lib/db/queries/sales").getDailyCloseData;

  beforeAll(async () => {
    const core = await import("@/lib/db/core");
    productsQueries = await import("@/lib/db/queries/products");
    ({ writeSaleTransaction } = await import("@/lib/hooks/pos-sale-writer"));
    ({ buildNewCartItem, repriceCartFromCatalog } = await import("@/lib/hooks/use-pos-cart-store"));
    ({ recordReturnDisposition } = await import("@/lib/db/queries/returns"));
    ({ applyPulledRecord } = await import("@/lib/db/sync-engine/pull-apply"));
    ({ getBIMetrics } = await import("@/lib/db/queries/bi-metrics"));
    ({ getDailyCloseData } = await import("@/lib/db/queries/sales"));

    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    const { runSchemaMigrations, makeSqlJsAdapter } = await import("@/lib/db/schema-migrations");
    await runSchemaMigrations(makeSqlJsAdapter(db));
    core.__setDatabaseForTesting(db);
    core.setActiveStoreId(STORE_ID);
    localStorage.setItem("dumos_user", JSON.stringify({ id: "cashier-1" }));
  });

  beforeEach(() => {
    db.run(`
      DELETE FROM stock_movements; DELETE FROM sale_item_batches; DELETE FROM return_items;
      DELETE FROM returns; DELETE FROM sale_items; DELETE FROM sales; DELETE FROM stock_batches;
      DELETE FROM products; DELETE FROM _sync_queue; DELETE FROM audit_logs; DELETE FROM stores;
    `);
    db.run(`INSERT INTO stores (id, name, store_type, allow_sale_without_stock) VALUES ('${STORE_ID}', 'Atelier', 'fashion', 1)`);
  });

  const baseSaleInput = (cart: ReturnType<typeof buildNewCartItem>[], total: number, extra: Record<string, unknown> = {}) => ({
    cart,
    subtotal: total,
    tax: 0,
    total,
    discount: 0,
    rawDiscount: 0,
    discountType: "fixed" as const,
    redeemedOption: null,
    selectedCustomer: null,
    canUseLoyaltyProgram: false,
    isResellerSale: false,
    markupType: null,
    resellerCommissionPercentage: 0,
    resellerMarkup: 0,
    resellerCommissionAmount: 0,
    paymentMethod: "cash" as const,
    amountPaid: String(total),
    paymentSplits: [],
    selectedAccountId: "",
    saleNote: "",
    isRefillDispense: false,
    cashierId: "cashier-1",
    transactionNumber: `TXN-${Date.now()}-${Math.random()}`,
    earnedPoints: 0,
    storeType: "fashion" as const,
    ...extra,
  });

  it("reads NULL vs 0 vs positive default_cost_price on catalog, snapshots into offline POS sale & sync queue, and keeps historical cost immutable", async () => {
    db.run(`
      INSERT INTO products (id, name, selling_price, track_stock, default_cost_price, store_id, _deleted) VALUES
        ('bespoke', 'Bespoke Senator', 45000, 0, 28000, '${STORE_ID}', 0),
        ('zero-cost', 'Free Alteration', 5000, 0, 0, '${STORE_ID}', 0),
        ('unknown-cost', 'Custom Gown', 60000, 0, NULL, '${STORE_ID}', 0),
        ('tracked-shirt', 'Ready Shirt', 12000, 1, 9999, '${STORE_ID}', 0)
    `);
    db.run(`
      INSERT INTO stock_batches (id, product_id, store_id, quantity, cost_price, is_active, _deleted)
      VALUES ('b-shirt', 'tracked-shirt', '${STORE_ID}', 4, 7000, 1, 0)
    `);

    const catalog = await productsQueries.getProductsWithStock();
    const byId = new Map(catalog.map((p) => [p.id, p]));
    expect(byId.get("bespoke")?.cost_price).toBe(28000);
    expect(byId.get("zero-cost")?.cost_price).toBe(0);
    expect(byId.get("unknown-cost")?.cost_price).toBeNull();
    expect(byId.get("tracked-shirt")?.cost_price).toBe(7000);

    const mustGet = <T,>(val: T | undefined, label: string): T => {
      expect(val, `expected ${label} in catalog`).toBeDefined();
      return val as T;
    };

    // Cart repricing distinguishes null vs 0 cleanly.
    const cart = [
      buildNewCartItem(mustGet(byId.get("bespoke"), "bespoke")),
      buildNewCartItem(mustGet(byId.get("zero-cost"), "zero-cost")),
      buildNewCartItem(mustGet(byId.get("unknown-cost"), "unknown-cost")),
      buildNewCartItem(mustGet(byId.get("tracked-shirt"), "tracked-shirt")),
    ];
    const saleId = await writeSaleTransaction(baseSaleInput(cart, 122000));

    expect(
      db.exec(`SELECT product_id, stock_batch_id, cost_price FROM sale_items WHERE sale_id = '${saleId}' ORDER BY product_id ASC`)[0].values,
    ).toEqual([
      ["bespoke", null, 28000],
      ["tracked-shirt", "b-shirt", 7000],
      ["unknown-cost", null, null],
      ["zero-cost", null, 0],
    ]);

    // Sync queue carries exact null / 0 / 28000 / 7000 payloads for push.
    const queuedPayloads = db
      .exec("SELECT payload FROM _sync_queue WHERE table_name = 'sale_items'")
      [0].values.map((r) => JSON.parse(String(r[0])) as { product_id: string; cost_price: number | null });
    const queuedByProduct = new Map(queuedPayloads.map((p) => [p.product_id, p.cost_price]));
    expect(queuedByProduct.get("bespoke")).toBe(28000);
    expect(queuedByProduct.get("zero-cost")).toBe(0);
    expect(queuedByProduct.get("unknown-cost")).toBeNull();
    expect(queuedByProduct.get("tracked-shirt")).toBe(7000);

    // Later pull updates product default_cost_price, reprice updates cart only, historical sale remains untouched.
    const cols = new Set(
      db.exec("PRAGMA table_info(products)")[0].values.map((r) => String(r[1])),
    );
    await applyPulledRecord(
      "products",
      { id: "bespoke", name: "Bespoke Senator", default_cost_price: "31500.00", track_stock: false, selling_price: "45000.00", _version: 2, _deleted: 0 },
      cols,
      { touchBatch: () => {}, skippedRecords: [], onDeferredDelta: () => {} },
    );
    const updatedCatalog = await productsQueries.getProductsWithStock();
    const repriced = repriceCartFromCatalog(cart, updatedCatalog);
    expect(repriced.cart.find((i) => i.product_id === "bespoke")?.cost_price).toBe(31500);
    expect(db.exec(`SELECT cost_price FROM sale_items WHERE sale_id = '${saleId}' AND product_id = 'bespoke'`)[0].values).toEqual([[28000]]);
  });

  it("handles owed-backorder and spot-sourced NULL stock_batch_id flows alongside untracked returns and BI reports", async () => {
    db.run(`
      INSERT INTO products (id, name, selling_price, track_stock, default_cost_price, store_id, _deleted) VALUES
        ('bespoke', 'Bespoke Senator', 45000, 0, 28000, '${STORE_ID}', 0),
        ('tracked-owed', 'Owed Jacket', 20000, 1, 9999, '${STORE_ID}', 0),
        ('tracked-spot', 'Spot Shoes', 15000, 1, 9999, '${STORE_ID}', 0)
    `);
    db.run(`
      INSERT INTO stock_batches (id, product_id, store_id, quantity, cost_price, is_active, _deleted)
      VALUES ('b-owed', 'tracked-owed', '${STORE_ID}', 0, 12000, 1, 0)
    `);

    const catalog = await productsQueries.getProductsWithStock();
    const byId = new Map(catalog.map((p) => [p.id, p]));

    const mustGet = <T,>(val: T | undefined, label: string): T => {
      expect(val, `expected ${label}`).toBeDefined();
      return val as T;
    };

    const saleId = await writeSaleTransaction(
      baseSaleInput(
        [
          buildNewCartItem(mustGet(byId.get("bespoke"), "bespoke")),
          buildNewCartItem(mustGet(byId.get("tracked-owed"), "tracked-owed")),
          buildNewCartItem(mustGet(byId.get("tracked-spot"), "tracked-spot"), { isSpotSourced: true, sourcingCost: 11000 }),
        ],
        80000,
        { recordShortfallAsOwed: true },
      ),
    );

    const lines = db.exec(
      `SELECT id, product_id, stock_batch_id, cost_price FROM sale_items WHERE sale_id = '${saleId}' ORDER BY product_id ASC`,
    )[0].values as [string, string, string | null, number | null][];
    expect(lines.map(([, pid, batchId, cost]) => [pid, batchId, cost])).toEqual([
      ["bespoke", null, 28000],
      ["tracked-owed", "b-owed", 12000],
      ["tracked-spot", null, 11000],
    ]);

    const periodStart = new Date(Date.now() - 86_400_000).toISOString();
    const prevStart = new Date(Date.now() - 2 * 86_400_000).toISOString();
    const periodEnd = new Date(Date.now() + 86_400_000).toISOString();
    const returnTime = new Date().toISOString();

    // BI + DailyClose report full costed COGS (28000 + 12000 + 11000 = 51000) and 0 uncosted.
    const metricsBeforeReturn = await getBIMetrics(periodStart, prevStart, undefined, periodEnd);
    expect(metricsBeforeReturn.cogsData[0].total).toBe(51000);
    expect(metricsBeforeReturn.cogsData[0].uncosted).toBe(0);

    // Return bespoke (untracked): no stock movement written; COGS return recorded cleanly in BI via return_items.
    const bespokeLine = lines.find(([, pid]) => pid === "bespoke");
    expect(bespokeLine).toBeDefined();
    const bespokeLineId = (bespokeLine as [string, string, string | null, number | null])[0];
    db.run(
      `INSERT INTO returns (id, sale_id, store_id, user_id, reason, total_refunded, created_at, _deleted)
       VALUES ('ret-1', '${saleId}', '${STORE_ID}', 'cashier-1', 'Size swap', 45000, '${returnTime}', 0)`,
    );
    db.run(
      `INSERT INTO return_items (id, return_id, sale_item_id, product_id, quantity, unit_price, subtotal, store_id, _deleted)
       VALUES ('ri-1', 'ret-1', '${bespokeLineId}', 'bespoke', 1, 45000, 45000, '${STORE_ID}', 0)`,
    );
    await recordReturnDisposition({
      saleItemId: bespokeLineId,
      productId: "bespoke",
      costPrice: 28000,
      returnQuantity: 1,
      returnId: "ret-1",
      saleId,
      performedBy: "cashier-1",
    });

    // Only the owed-backorder movements exist (no restock movement created for bespoke).
    const movementProducts = db
      .exec("SELECT DISTINCT product_id FROM stock_movements ORDER BY product_id ASC")[0]
      .values.map((r) => r[0]);
    expect(movementProducts).toEqual(["tracked-owed"]);

    const metricsAfterReturn = await getBIMetrics(periodStart, prevStart, undefined, periodEnd);
    expect(metricsAfterReturn.returnedCogsData[0].total).toBe(28000);

    const now = new Date();
    const todayLocal = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const dailyClose = await getDailyCloseData(todayLocal, "fashion");
    expect(dailyClose.returnItemsToday[0].med_cost_price).toBe(28000);
  });
});
