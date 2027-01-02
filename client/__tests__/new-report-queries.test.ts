import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import initSqlJs, { type Database } from "sql.js";
import { addDays, format } from "date-fns";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));

const dayFromNow = (days: number) => format(addDays(new Date(), days), "yyyy-MM-dd");
const FROM = new Date(2026, 11, 1).toISOString();
const TO = new Date(2026, 11, 31, 23, 59).toISOString();
const inRange = (day: number, hour = 10) => new Date(2026, 11, day, hour).toISOString();

describe("report queries built on local data", () => {
  let db: Database;
  let core: typeof import("@/lib/db/core");
  let q: typeof import("@/lib/db/queries/reports-extended");

  beforeAll(async () => {
    core = await import("@/lib/db/core");
    q = await import("@/lib/db/queries/reports-extended");
    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    const { runSchemaMigrations, makeSqlJsAdapter } = await import("@/lib/db/schema-migrations");
    await runSchemaMigrations(makeSqlJsAdapter(db));
    core.__setDatabaseForTesting(db);
  });

  beforeEach(() => {
    db.run(`DELETE FROM products; DELETE FROM stock_batches; DELETE FROM stock_movements; DELETE FROM users;
      DELETE FROM sales; DELETE FROM sale_items; DELETE FROM returns; DELETE FROM return_items;
      DELETE FROM prescriptions; DELETE FROM prescription_items;`);
    core.setActiveStoreId("store-a");
    db.run(`INSERT INTO users (id, first_name, last_name, username, store_id, _deleted) VALUES ('u1', 'Ada', 'Obi', 'ada', 'store-a', 0)`);
    db.run(`INSERT INTO products (id, name, reorder_level, track_stock, base_unit, store_id, _deleted) VALUES
      ('p1', 'Amoxil 500mg', 10, 1, 'Caps', 'store-a', 0),
      ('p2', 'Delivery fee', 5, 0, 'Unit', 'store-a', 0),
      ('p3', 'No reorder level', 0, 1, 'Unit', 'store-a', 0),
      ('px', 'Other store', 10, 1, 'Unit', 'store-b', 0)`);
  });

  const batch = (id: string, product: string, qty: number, expiry: string | null, cost = 50, store = "store-a") =>
    db.run(
      `INSERT INTO stock_batches (id, product_id, batch_number, expiry_date, quantity, cost_price, store_id, _deleted) VALUES (?, ?, ?, ?, ?, ?, ?, 0)`,
      [id, product, `B-${id}`, expiry, qty, cost, store],
    );

  describe("near-expiry & expired", () => {
    it("lists expired and soon-to-expire batches with stock, soonest first, and leaves the rest out", async () => {
      batch("soon", "p1", 3, dayFromNow(20));
      batch("gone", "p1", 2, dayFromNow(-5));
      batch("later", "p1", 4, dayFromNow(200));
      batch("empty", "p1", 0, dayFromNow(10));
      batch("other", "px", 9, dayFromNow(10), 50, "store-b");

      const rows = await q.fetchNearExpiryReportData();
      expect(rows.map((r) => r.Batch)).toEqual(["B-gone", "B-soon"]);
      expect(rows[0]).toMatchObject({ Status: "Expired", "Days Left": -5, Qty: 2, "Cost Value": 100 });
      expect(rows[1]).toMatchObject({ Status: "Expires in 20 days", "Days Left": 20, Qty: 3 });
    });
  });

  describe("low stock & reorder", () => {
    it("lists tracked products that are out of stock or at their reorder level, not counting expired stock", async () => {
      batch("a", "p1", 3, dayFromNow(30));
      batch("b", "p1", 4, null);
      batch("c", "p1", 50, dayFromNow(-1));
      batch("d", "p2", 0, null);
      batch("e", "p3", 0, null);

      const rows = await q.fetchLowStockReportData();
      expect(rows).toEqual([
        { Product: "No reorder level", "In Stock": 0, "Reorder Level": 0, "Short By": 0, "Max Stock": null, "Suggested Order Qty": null, Unit: "Unit", Status: "Out of stock" },
        { Product: "Amoxil 500mg", "In Stock": 7, "Reorder Level": 10, "Short By": 3, "Max Stock": null, "Suggested Order Qty": null, Unit: "Caps", Status: "Low" },
      ]);
    });
  });

  describe("stock adjustments", () => {
    const movement = (id: string, referenceType: string, qty: number, createdAt: string, reason = "Damage — dropped") =>
      db.run(
        `INSERT INTO stock_movements (id, product_id, movement_type, quantity, unit_cost, reference_type, reason, performed_by, created_at, store_id, _deleted)
         VALUES (?, 'p1', 'adjustment', ?, 50, ?, ?, 'u1', ?, 'store-a', 0)`,
        [id, qty, referenceType, reason, createdAt],
      );

    it("lists manual adjustments and stock counts in the period, with who made them and the value", async () => {
      movement("m1", "stock_adjustment", -2, inRange(10));
      movement("m2", "stock_audit", 1, inRange(12), "Cycle count");
      movement("m3", "backorder", -1, inRange(12));
      movement("m4", "stock_adjustment", -1, new Date(2026, 10, 1).toISOString());

      const rows = await q.fetchStockAdjustmentsReportData(FROM, TO);
      expect(rows.map((r) => r.Source)).toEqual(["Stock count", "Adjustment"]);
      expect(rows[1]).toMatchObject({ Product: "Amoxil 500mg", Change: -2, Value: -100, Reason: "Damage — dropped", By: "Ada Obi" });
    });
  });

  describe("returns & refunds", () => {
    it("lists each return in the period with the sale, the items, the amount and the reason", async () => {
      db.run(`INSERT INTO sales (id, transaction_number, store_id, user_id, total_amount, subtotal, transaction_date, _deleted) VALUES ('s1', 'TXN-1', 'store-a', 'u1', 1000, 1000, ?, 0)`, [inRange(2)]);
      db.run(`INSERT INTO sale_items (id, sale_id, product_id, product_name, quantity, unit_price, total_price, store_id, _deleted) VALUES ('si1', 's1', 'p1', 'Amoxil 500mg', 4, 250, 1000, 'store-a', 0)`);
      db.run(`INSERT INTO returns (id, sale_id, user_id, reason, total_refunded, created_at, store_id, _deleted) VALUES ('r1', 's1', 'u1', 'Wrong strength', 500, ?, 'store-a', 0), ('r2', 's1', 'u1', 'Old', 100, ?, 'store-a', 0)`, [inRange(3), new Date(2026, 10, 3).toISOString()]);
      db.run(`INSERT INTO return_items (id, return_id, sale_item_id, product_id, quantity, unit_price, subtotal, store_id, _deleted) VALUES ('ri1', 'r1', 'si1', 'p1', 2, 250, 500, 'store-a', 0)`);

      const rows = await q.fetchReturnsReportData(FROM, TO);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ "Sale #": "TXN-1", Items: "Amoxil 500mg ×2", Refunded: 500, Reason: "Wrong strength", "Processed By": "Ada Obi" });
    });
  });

  describe("VAT summary", () => {
    it("totals VAT charged per month and backs out the VAT share of refunds", async () => {
      db.run(`INSERT INTO sales (id, transaction_number, store_id, total_amount, subtotal, tax_amount, transaction_date, _deleted) VALUES
        ('s1', 'TXN-1', 'store-a', 1075, 1000, 75, ?, 0),
        ('s2', 'TXN-2', 'store-a', 2150, 2000, 150, ?, 0),
        ('s3', 'TXN-3', 'store-a', 500, 500, 0, ?, 0)`, [inRange(2), inRange(9), inRange(9)]);
      db.run(`INSERT INTO returns (id, sale_id, user_id, total_refunded, created_at, store_id, _deleted) VALUES ('r1', 's2', 'u1', 1075, ?, 'store-a', 0)`, [inRange(10)]);

      const rows = await q.fetchVatReportData(FROM, TO);
      expect(rows).toEqual([
        { Month: "2026-12", "Sales incl. VAT": 3725, "VAT Collected": 225, "VAT Refunded": 75, "Net VAT": 150 },
      ]);
    });
  });

  describe("prescriptions dispensed", () => {
    it("lists prescriptions dispensed in the period with patient, doctor and items", async () => {
      db.run(`INSERT INTO prescriptions (id, prescription_number, user_id, patient_name, doctor_name, status, total_cost, dispensed_at, store_id, _deleted) VALUES
        ('rx1', 'RX-1', 'u1', 'Patient A', 'Dr Bello', 'dispensed', 2500, ?, 'store-a', 0),
        ('rx2', 'RX-2', 'u1', 'Patient B', 'Dr Bello', 'pending', 900, NULL, 'store-a', 0),
        ('rx3', 'RX-3', 'u1', 'Patient C', 'Dr Bello', 'dispensed', 900, ?, 'store-a', 0)`, [inRange(5), new Date(2026, 9, 1).toISOString()]);
      db.run(`INSERT INTO prescription_items (id, prescription_id, product_name, quantity, store_id, _deleted) VALUES ('pi1', 'rx1', 'Amoxil 500mg', 21, 'store-a', 0)`);

      const rows = await q.fetchPrescriptionsDispensedReportData(FROM, TO);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ "Rx #": "RX-1", Patient: "Patient A", Doctor: "Dr Bello", Items: "Amoxil 500mg ×21", "Entered By": "Ada Obi", Total: 2500 });
    });
  });
});
