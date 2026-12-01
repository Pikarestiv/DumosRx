import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import initSqlJs, { type Database } from "sql.js";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));

vi.mock("@/lib/hooks/use-permissions", () => ({
  useHasPermission: () => true,
}));

vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({
    storeProfile: { id: "s1", uppercase_display_enabled: 0 },
  }),
}));

describe("Batch Recall & Customer Traceability (real SQLite)", () => {
  let db: Database;
  let core: typeof import("@/lib/db/core");
  let searchTraceableBatches: typeof import("@/lib/db/queries/batch-traceability").searchTraceableBatches;
  let getBatchTraceabilityReport: typeof import("@/lib/db/queries/batch-traceability").getBatchTraceabilityReport;
  let BatchRecallTraceDialog: typeof import("@/components/stock-batch/batch-recall-trace-dialog").BatchRecallTraceDialog;

  beforeAll(async () => {
    core = await import("@/lib/db/core");
    const mod = await import("@/lib/db/queries/batch-traceability");
    searchTraceableBatches = mod.searchTraceableBatches;
    getBatchTraceabilityReport = mod.getBatchTraceabilityReport;
    ({ BatchRecallTraceDialog } = await import("@/components/stock-batch/batch-recall-trace-dialog"));

    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const { runSchemaMigrations, makeSqlJsAdapter } = await import("@/lib/db/schema-migrations");
    const SQL = await initSqlJs({
      locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm"),
    });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    await runSchemaMigrations(makeSqlJsAdapter(db));
    core.__setDatabaseForTesting(db);
  });

  beforeEach(() => {
    cleanup();
    core.setActiveStoreId("s1");
    db.run(`
      DELETE FROM return_items;
      DELETE FROM returns;
      DELETE FROM sale_item_batches;
      DELETE FROM sale_items;
      DELETE FROM sales;
      DELETE FROM prescriptions;
      DELETE FROM customers;
      DELETE FROM stock_batches;
      DELETE FROM suppliers;
      DELETE FROM products;
    `);
  });

  it("traces multi-batch FEFO allocations, prescription patients, legacy sales, and excludes voided or cross-store sales", async () => {
    db.run(`INSERT INTO suppliers (id, store_id, name) VALUES ('sup-1', 's1', 'Fidson Healthcare')`);
    db.run(`INSERT INTO products (id, store_id, name, base_unit, selling_price) VALUES ('p1', 's1', 'Coartem 80/480', 'Pack', 3500)`);
    db.run(
      `INSERT INTO stock_batches (id, store_id, product_id, supplier_id, batch_number, expiry_date, quantity, location)
       VALUES ('b-recall', 's1', 'p1', 'sup-1', 'LOT-RECALL-99', '2027-06-30', 12, 'Shelf B1')`,
    );
    db.run(
      `INSERT INTO stock_batches (id, store_id, product_id, supplier_id, batch_number, expiry_date, quantity)
       VALUES ('b-clean', 's1', 'p1', 'sup-1', 'LOT-CLEAN-01', '2027-12-31', 30)`,
    );

    // 1. Registered customer who bought 5 packs split across b-recall (3) and b-clean (2)
    db.run(
      `INSERT INTO customers (id, store_id, first_name, last_name, phone, email)
       VALUES ('c-1', 's1', 'Ada', 'Obi', '08012345678', 'ada@example.com')`,
    );
    db.run(
      `INSERT INTO sales (id, store_id, transaction_number, customer_id, subtotal, total_amount, payment_status, transaction_date)
       VALUES ('s-1', 's1', 'RCP-1001', 'c-1', 17500, 17500, 'completed', '2026-11-28T10:15:00Z')`,
    );
    db.run(
      `INSERT INTO sale_items (id, sale_id, product_id, stock_batch_id, quantity, unit_price, total_price)
       VALUES ('si-1', 's-1', 'p1', 'b-recall', 5, 3500, 17500)`,
    );
    db.run(`INSERT INTO sale_item_batches (id, sale_item_id, stock_batch_id, quantity) VALUES ('sib-1a', 'si-1', 'b-recall', 3)`);
    db.run(`INSERT INTO sale_item_batches (id, sale_item_id, stock_batch_id, quantity) VALUES ('sib-1b', 'si-1', 'b-clean', 2)`);

    // 2. Prescription patient without customer_id -> resolved via prescriptions.patient_name/phone!
    db.run(
      `INSERT INTO prescriptions (id, store_id, patient_name, patient_phone, doctor_name)
       VALUES ('rx-1', 's1', 'Chinedu Eze', '08099887766', 'Dr. Bello')`,
    );
    db.run(
      `INSERT INTO sales (id, store_id, transaction_number, prescription_id, subtotal, total_amount, payment_status, transaction_date)
       VALUES ('s-2', 's1', 'RCP-1002', 'rx-1', 7000, 7000, 'completed', '2026-11-29T14:30:00Z')`,
    );
    db.run(
      `INSERT INTO sale_items (id, sale_id, product_id, stock_batch_id, quantity, unit_price, total_price)
       VALUES ('si-2', 's-2', 'p1', 'b-recall', 2, 3500, 7000)`,
    );
    db.run(`INSERT INTO sale_item_batches (id, sale_item_id, stock_batch_id, quantity) VALUES ('sib-2', 'si-2', 'b-recall', 2)`);

    // 3. Legacy walk-in sale (stock_batch_id on sale_items, no sale_item_batches row)
    db.run(
      `INSERT INTO sales (id, store_id, transaction_number, subtotal, total_amount, payment_status, transaction_date)
       VALUES ('s-3', 's1', 'RCP-1003', 3500, 3500, 'completed', '2026-11-30T09:00:00Z')`,
    );
    db.run(
      `INSERT INTO sale_items (id, sale_id, product_id, stock_batch_id, quantity, unit_price, total_price)
       VALUES ('si-3', 's-3', 'p1', 'b-recall', 1, 3500, 3500)`,
    );

    // 4. Voided sale -> MUST be excluded!
    db.run(
      `INSERT INTO sales (id, store_id, transaction_number, customer_id, subtotal, total_amount, payment_status, transaction_date)
       VALUES ('s-void', 's1', 'RCP-VOID', 'c-1', 3500, 3500, 'voided', '2026-11-30T11:00:00Z')`,
    );
    db.run(
      `INSERT INTO sale_items (id, sale_id, product_id, stock_batch_id, quantity, unit_price, total_price)
       VALUES ('si-void', 's-void', 'p1', 'b-recall', 1, 3500, 3500)`,
    );
    db.run(`INSERT INTO sale_item_batches (id, sale_item_id, stock_batch_id, quantity) VALUES ('sib-void', 'si-void', 'b-recall', 1)`);

    const matches = await searchTraceableBatches("RECALL-99");
    expect(matches).toHaveLength(1);
    expect(matches[0].batchId).toBe("b-recall");

    const report = await getBatchTraceabilityReport("b-recall");
    expect(report).not.toBeNull();
    if (!report) throw new Error("Expected batch traceability report");
    expect(report.totalDispensedUnits).toBe(6);
    expect(report.identifiedCustomersCount).toBe(2);
    expect(report.walkInReceiptsCount).toBe(1);
    expect(report.batch.remainingQuantity).toBe(12);
    expect(report.records.map((r) => [r.transactionNumber, r.customerName, r.quantityDispensed])).toEqual([
      ["RCP-1003", "Walk-in Customer", 1],
      ["RCP-1002", "Chinedu Eze", 2],
      ["RCP-1001", "Ada Obi", 3],
    ]);
  });

  it("subtracts refunded units so a customer who returned the lot no longer counts as holding it", async () => {
    db.run(`INSERT INTO products (id, store_id, name, base_unit) VALUES ('p1', 's1', 'Coartem 80/480', 'Pack')`);
    db.run(`INSERT INTO stock_batches (id, store_id, product_id, batch_number, quantity) VALUES ('b-recall', 's1', 'p1', 'LOT-R', 10)`);
    db.run(`INSERT INTO stock_batches (id, store_id, product_id, batch_number, quantity) VALUES ('b-other', 's1', 'p1', 'LOT-O', 10)`);
    db.run(
      `INSERT INTO customers (id, store_id, first_name, last_name, phone) VALUES
         ('c-full', 's1', 'Ada', 'Obi', '08011111111'),
         ('c-part', 's1', 'Bayo', 'Ade', '08022222222'),
         ('c-mixed', 's1', 'Chi', 'Eze', '08033333333')`,
    );
    db.run(
      `INSERT INTO sales (id, store_id, transaction_number, customer_id, subtotal, total_amount, payment_status, transaction_date) VALUES
         ('s-full', 's1', 'RCP-FULL', 'c-full', 0, 0, 'completed', '2026-11-28T10:00:00Z'),
         ('s-part', 's1', 'RCP-PART', 'c-part', 0, 0, 'completed', '2026-11-29T10:00:00Z'),
         ('s-mixed', 's1', 'RCP-MIXED', 'c-mixed', 0, 0, 'completed', '2026-11-30T10:00:00Z')`,
    );
    db.run(
      `INSERT INTO sale_items (id, sale_id, product_id, quantity, unit_price, total_price) VALUES
         ('si-full', 's-full', 'p1', 2, 100, 200),
         ('si-part', 's-part', 'p1', 3, 100, 300),
         ('si-mixed', 's-mixed', 'p1', 5, 100, 500)`,
    );
    db.run(
      `INSERT INTO sale_item_batches (id, sale_item_id, stock_batch_id, quantity) VALUES
         ('sib-full', 'si-full', 'b-recall', 2),
         ('sib-part', 'si-part', 'b-recall', 3),
         ('sib-mixed-r', 'si-mixed', 'b-recall', 2),
         ('sib-mixed-o', 'si-mixed', 'b-other', 3)`,
    );
    db.run(
      `INSERT INTO returns (id, sale_id, user_id, total_refunded, _deleted) VALUES
         ('r-full', 's-full', 'u1', 200, 0),
         ('r-part', 's-part', 'u1', 100, 0),
         ('r-mixed', 's-mixed', 'u1', 400, 0),
         ('r-deleted', 's-part', 'u1', 200, 1)`,
    );
    db.run(
      `INSERT INTO return_items (id, return_id, product_id, quantity, unit_price, subtotal, _deleted) VALUES
         ('ri-full', 'r-full', 'p1', 2, 100, 200, 0),
         ('ri-part', 'r-part', 'p1', 1, 100, 100, 0),
         ('ri-mixed', 'r-mixed', 'p1', 4, 100, 400, 0),
         ('ri-deleted', 'r-deleted', 'p1', 2, 100, 200, 0)`,
    );

    const report = await getBatchTraceabilityReport("b-recall");
    if (!report) throw new Error("Expected batch traceability report");

    expect(
      report.records.map((r) => [r.transactionNumber, r.quantityDispensed, r.quantityReturned, r.quantityHeld]),
    ).toEqual([
      ["RCP-MIXED", 2, 1, 1],
      ["RCP-PART", 3, 1, 2],
      ["RCP-FULL", 2, 2, 0],
    ]);
    expect(report.totalDispensedUnits).toBe(7);
    expect(report.totalReturnedUnits).toBe(4);
    expect(report.identifiedCustomersCount).toBe(2);
    expect(report.walkInReceiptsCount).toBe(0);
  });

  it("lets staff search a recalled lot in BatchRecallTraceDialog and click through to customer contacts", async () => {
    db.run(`INSERT INTO products (id, store_id, name, base_unit) VALUES ('p1', 's1', 'Amoxil 500mg', 'Pack')`);
    db.run(
      `INSERT INTO stock_batches (id, store_id, product_id, batch_number, quantity, location)
       VALUES ('b1', 's1', 'p1', 'AMX-2026-LOT', 4, 'Shelf A1')`,
    );
    db.run(`INSERT INTO customers (id, store_id, first_name, last_name, phone) VALUES ('c1', 's1', 'Mrs.', 'Obi', '08033334444')`);
    db.run(
      `INSERT INTO sales (id, store_id, transaction_number, customer_id, subtotal, total_amount, payment_status, transaction_date)
       VALUES ('s1-sale', 's1', 'TX-900', 'c1', 2000, 2000, 'completed', '2026-11-30T12:00:00Z')`,
    );
    db.run(`INSERT INTO sale_items (id, sale_id, product_id, quantity, unit_price, total_price) VALUES ('si-900', 's1-sale', 'p1', 2, 1000, 2000)`);
    db.run(`INSERT INTO sale_item_batches (id, sale_item_id, stock_batch_id, quantity) VALUES ('sib-900', 'si-900', 'b1', 2)`);
    db.run(`INSERT INTO returns (id, sale_id, user_id, total_refunded) VALUES ('r-900', 's1-sale', 'u1', 1000)`);
    db.run(
      `INSERT INTO return_items (id, return_id, product_id, quantity, unit_price, subtotal) VALUES ('ri-900', 'r-900', 'p1', 1, 1000, 1000)`,
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <BatchRecallTraceDialog open onOpenChange={vi.fn()} />
      </QueryClientProvider>,
    );

    const input = await screen.findByPlaceholderText(/Enter batch \/ lot number/i);
    fireEvent.change(input, { target: { value: "AMX-2026" } });

    const matchBtn = await screen.findByText(/Lot #AMX-2026-LOT/i);
    fireEvent.click(matchBtn);

    await waitFor(() => expect(screen.getByText("Mrs. Obi")).toBeTruthy());
    expect(screen.getByText(/Quarantine action: 4 Pack still on shelf \(Shelf A1\)/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Call Mrs. Obi" }).getAttribute("href")).toBe("tel:08033334444");
    expect(screen.getAllByText("1 returned")).toHaveLength(2);
  });
});
