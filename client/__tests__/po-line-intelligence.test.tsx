import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import initSqlJs, { type Database } from "sql.js";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));

vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({
    storeProfile: { id: "branch-a", currency: "NGN" },
    activeStoreId: "branch-a",
    availableStores: [
      { id: "branch-a", name: "Branch A (Ikeja)" },
      { id: "branch-b", name: "Branch B (Lekki)" },
    ],
  }),
}));

vi.mock("@/lib/context/auth-context", () => ({
  useAuth: () => ({ user: { id: "u1", role: "store_owner" } }),
  checkIsAdmin: () => true,
}));

vi.mock("@/lib/hooks/use-permissions", () => ({
  useHasPermission: () => true,
}));

vi.mock("@/lib/hooks/use-stock-visibility", () => ({
  useStockVisibility: () => ({ canSeeQuantities: true }),
}));

vi.mock("@/hooks/use-media-query", () => ({
  useMediaQuery: () => true,
}));

vi.mock("@/lib/hooks/use-hydrated", () => ({
  useHydrated: () => true,
}));

function isoDaysOffset(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

describe("PO Supplier Price History & Multi-Branch Stock Rebalance (real SQLite)", () => {
  let db: Database;
  let core: typeof import("@/lib/db/core");
  let getSupplierPriceInsightsForProducts: typeof import("@/lib/db/queries/po-line-intelligence").getSupplierPriceInsightsForProducts;
  let getSiblingBranchExcessForProducts: typeof import("@/lib/db/queries/po-line-intelligence").getSiblingBranchExcessForProducts;
  let formatSupplierPriceComparison: typeof import("@/lib/db/queries/po-line-intelligence").formatSupplierPriceComparison;
  let POLineIntelligenceCues: typeof import("@/components/procurement/po-line-intelligence-cues").POLineIntelligenceCues;
  let TransferStockDialog: typeof import("@/components/stock-batch/transfer-stock-dialog").TransferStockDialog;

  beforeAll(async () => {
    core = await import("@/lib/db/core");
    const mod = await import("@/lib/db/queries/po-line-intelligence");
    getSupplierPriceInsightsForProducts = mod.getSupplierPriceInsightsForProducts;
    getSiblingBranchExcessForProducts = mod.getSiblingBranchExcessForProducts;
    formatSupplierPriceComparison = mod.formatSupplierPriceComparison;
    ({ POLineIntelligenceCues } = await import("@/components/procurement/po-line-intelligence-cues"));
    ({ TransferStockDialog } = await import("@/components/stock-batch/transfer-stock-dialog"));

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
    core.setActiveStoreId("branch-a");
    db.run(`
      DELETE FROM purchase_order_items;
      DELETE FROM purchase_orders;
      DELETE FROM sale_items;
      DELETE FROM sales;
      DELETE FROM stock_batches;
      DELETE FROM products;
      DELETE FROM suppliers;
      DELETE FROM stores;
    `);
    db.run(`INSERT INTO stores (id, name) VALUES ('branch-a', 'Branch A (Ikeja)'), ('branch-b', 'Branch B (Lekki)')`);
  });

  it("compares latest supplier base-unit cost against cheaper prior supplier and normalizes bulk PO units", async () => {
    db.run(`INSERT INTO suppliers (id, store_id, name) VALUES ('sup-fidson', 'branch-a', 'Fidson'), ('sup-xyz', 'branch-a', 'XYZ Pharma')`);
    db.run(`INSERT INTO products (id, store_id, name, base_unit, bulk_unit, units_per_bulk) VALUES ('p1', 'branch-a', 'Amoxil 500mg', 'Pack', 'Carton', 10)`);

    // Earlier PO from Fidson: Carton of 10 at 14,000 => 1,400 per Pack!
    db.run(
      `INSERT INTO purchase_orders (id, store_id, supplier_id, status, order_date, created_at)
       VALUES ('po-old', 'branch-a', 'sup-fidson', 'received', '2026-10-01', '2026-10-01T10:00:00Z')`,
    );
    db.run(
      `INSERT INTO purchase_order_items (id, po_id, product_id, bulk_quantity, units_per_bulk, unit_cost, subtotal)
       VALUES ('poi-old', 'po-old', 'p1', 2, 10, 14000, 28000)`,
    );

    // Most recent PO from XYZ Pharma: Carton of 10 at 15,500 => 1,550 per Pack!
    db.run(
      `INSERT INTO purchase_orders (id, store_id, supplier_id, status, order_date, created_at)
       VALUES ('po-latest', 'branch-a', 'sup-xyz', 'received', '2026-11-15', '2026-11-15T10:00:00Z')`,
    );
    db.run(
      `INSERT INTO purchase_order_items (id, po_id, product_id, bulk_quantity, units_per_bulk, unit_cost, subtotal)
       VALUES ('poi-latest', 'po-latest', 'p1', 1, 10, 15500, 15500)`,
    );

    const insights = await getSupplierPriceInsightsForProducts(["p1"]);
    const insight = insights.get("p1");
    expect(insight).toBeDefined();
    if (!insight) throw new Error("Expected price insight");
    expect(insight.lastQuote.supplierName).toBe("XYZ Pharma");
    expect(insight.lastQuote.baseUnitCost).toBe(1550);
    expect(insight.comparisonQuote?.supplierName).toBe("Fidson");
    expect(insight.comparisonQuote?.baseUnitCost).toBe(1400);
    expect(insight.hasCheaperAlternative).toBe(true);

    const formatted = formatSupplierPriceComparison(insight, (n) => `₦${n.toLocaleString()}`);
    expect(formatted).toBe("Last bought at ₦1,550 from XYZ Pharma (vs ₦1,400 from Fidson)");
  });

  it("does not treat an Opening Stock import batch as something that was bought", async () => {
    db.run(`INSERT INTO suppliers (id, store_id, name) VALUES ('sup-system', 'branch-a', 'System')`);
    db.run(`INSERT INTO products (id, store_id, name, base_unit) VALUES ('p-open', 'branch-a', 'Visita Soap', 'Unit')`);
    db.run(
      `INSERT INTO stock_batches (id, product_id, store_id, supplier_id, batch_number, quantity, cost_price, created_at)
       VALUES ('b-open', 'p-open', 'branch-a', 'sup-system', 'Opening Stock', 0, 650, '2026-10-13T14:05:15Z')`,
    );

    expect((await getSupplierPriceInsightsForProducts(["p-open"])).get("p-open")).toBeUndefined();
  });

  it("excludes Opening Stock 2 and import-provenance batches from supplier quotes while keeping received PO batches", async () => {
    db.run(`INSERT INTO suppliers (id, store_id, name) VALUES ('sup-imp', 'branch-a', 'Import Co'), ('sup-po', 'branch-a', 'Real Supplier')`);
    db.run(`INSERT INTO products (id, store_id, name, base_unit) VALUES ('p-imp2', 'branch-a', 'Ibuprofen', 'Pack'), ('p-lot', 'branch-a', 'Paracetamol', 'Pack')`);
    db.run(
      `INSERT INTO stock_batches (id, product_id, store_id, supplier_id, batch_number, quantity, cost_price, created_at)
       VALUES ('b-open2', 'p-imp2', 'branch-a', 'sup-imp', 'Opening Stock 2', 5, 400, '2026-10-13T14:05:15Z'),
              ('b-lot-imp', 'p-lot', 'branch-a', 'sup-imp', 'LOT-123', 10, 300, '2026-10-13T14:05:15Z')`,
    );
    db.run(
      `INSERT INTO stock_movements (id, store_id, product_id, stock_batch_id, movement_type, quantity, reference_type)
       VALUES ('m-lot-imp', 'branch-a', 'p-lot', 'b-lot-imp', 'purchase', 10, 'import')`,
    );
    db.run(
      `INSERT INTO purchase_orders (id, store_id, supplier_id, status, order_date, created_at)
       VALUES ('po-real', 'branch-a', 'sup-po', 'received', '2026-11-01', '2026-11-01T10:00:00Z')`,
    );
    db.run(
      `INSERT INTO purchase_order_items (id, po_id, product_id, bulk_quantity, units_per_bulk, unit_cost, subtotal)
       VALUES ('poi-real', 'po-real', 'p-imp2', 2, 1, 500, 1000)`,
    );

    const insights = await getSupplierPriceInsightsForProducts(["p-imp2", "p-lot"]);
    expect(insights.get("p-imp2")?.lastQuote.supplierName).toBe("Real Supplier");
    expect(insights.get("p-imp2")?.lastQuote.baseUnitCost).toBe(500);
    expect(insights.get("p-imp2")?.comparisonQuote).toBeNull();
    expect(insights.get("p-lot")).toBeUndefined();
  });

  it("counts a purchase with no supplier as a walk-in quote, so a newer walk-in price is the last bought", async () => {
    db.run(`INSERT INTO suppliers (id, store_id, name) VALUES ('sup-emzor', 'branch-a', 'Emzor')`);
    db.run(`INSERT INTO products (id, store_id, name, base_unit) VALUES ('p-walk', 'branch-a', 'Visita Soap', 'Unit')`);
    db.run(
      `INSERT INTO stock_batches (id, product_id, store_id, supplier_id, batch_number, quantity, cost_price, created_at)
       VALUES ('b-emzor', 'p-walk', 'branch-a', 'sup-emzor', 'EM-1', 5, 650, '2026-10-20T10:00:00Z'),
              ('b-walk', 'p-walk', 'branch-a', NULL, '0CC0BA63', 20, 900, '2026-11-21T00:18:21Z')`,
    );

    const insight = (await getSupplierPriceInsightsForProducts(["p-walk"])).get("p-walk");
    expect([insight?.lastQuote.supplierName, insight?.lastQuote.baseUnitCost]).toEqual(["Walk-in purchase", 900]);
    expect([insight?.comparisonQuote?.supplierName, insight?.comparisonQuote?.baseUnitCost]).toEqual(["Emzor", 650]);
    expect(formatSupplierPriceComparison(insight!, (n) => `₦${n.toLocaleString()}`)).toBe(
      "Last bought at ₦900 from Walk-in purchase (vs ₦650 from Emzor)",
    );
  });

  it("does not count a pending walk-in draft as something that was bought", async () => {
    db.run(`INSERT INTO products (id, store_id, name, base_unit) VALUES ('p-draft', 'branch-a', 'Visita Soap', 'Unit')`);
    db.run(
      `INSERT INTO purchase_orders (id, store_id, supplier_id, status, created_at)
       VALUES ('po-draft', 'branch-a', NULL, 'pending', '2026-12-01T10:00:00Z')`,
    );
    db.run(
      `INSERT INTO purchase_order_items (id, po_id, product_id, bulk_quantity, units_per_bulk, unit_cost, subtotal)
       VALUES ('poi-draft', 'po-draft', 'p-draft', 5, 1, 950, 4750)`,
    );

    expect((await getSupplierPriceInsightsForProducts(["p-draft"])).get("p-draft")).toBeUndefined();
  });

  it("does not label a real supplier as walk-in when that supplier's row is missing on this device", async () => {
    db.run(`INSERT INTO products (id, store_id, name, base_unit) VALUES ('p-gone', 'branch-a', 'Visita Soap', 'Unit')`);
    db.run(
      `INSERT INTO stock_batches (id, product_id, store_id, supplier_id, batch_number, quantity, cost_price, created_at)
       VALUES ('b-gone', 'p-gone', 'branch-a', 'sup-not-pulled-yet', 'GN-1', 5, 700, '2026-11-01T10:00:00Z')`,
    );

    expect((await getSupplierPriceInsightsForProducts(["p-gone"])).get("p-gone")).toBeUndefined();
  });

  it("shows no last-bought line when there is only one source to compare against", () => {
    const lastQuote = { supplierId: "walk-in", supplierName: "Walk-in purchase", baseUnitCost: 900, recordedAt: "2026-11-21" };
    const { container } = render(
      <POLineIntelligenceCues
        priceInsight={{ productId: "p-walk", lastQuote, comparisonQuote: null, hasCheaperAlternative: false }}
        canViewCost
        canTransfer={false}
      />,
    );
    expect(container.textContent).toBe("");
  });

  it("flags excess or expiring stock in Branch B when ordering for Branch A and pre-fills TransferStockDialog", async () => {
    db.run(
      `INSERT INTO products (id, store_id, name, strength, barcode, reorder_level)
       VALUES ('p-a', 'branch-a', 'Augmentin', '625mg', '5010001', 10)`,
    );
    db.run(
      `INSERT INTO products (id, store_id, name, strength, barcode, reorder_level)
       VALUES ('p-b', 'branch-b', 'Augmentin', '625mg', '5010001', 10)`,
    );
    db.run(
      `INSERT INTO stock_batches (id, store_id, product_id, batch_number, quantity, cost_price, expiry_date, is_active)
       VALUES ('b-lekki', 'branch-b', 'p-b', 'LOT-LEKKI', 80, 4500, ?, 1)`,
      [isoDaysOffset(45)],
    );

    const rebalances = await getSiblingBranchExcessForProducts(["p-a"]);
    const suggestion = rebalances.get("p-a");
    expect(suggestion).toBeDefined();
    expect(suggestion!.sourceStoreName).toBe("Branch B (Lekki)");
    expect(suggestion!.availableQty).toBe(80);
    expect(suggestion!.expiringIn60dQty).toBe(80);

    const onRequestTransfer = vi.fn();
    render(
      <POLineIntelligenceCues
        rebalance={suggestion}
        canViewCost
        canTransfer
        onRequestTransfer={onRequestTransfer}
      />,
    );

    expect(screen.getByText(/Branch B \(Lekki\) has/)).toBeTruthy();
    expect(screen.getByText(/\(80 expiring in 60d\)/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /1-click Transfer/i }));
    expect(onRequestTransfer).toHaveBeenCalledWith(suggestion);

    render(
      <TransferStockDialog
        open
        onOpenChange={vi.fn()}
        onTransferred={vi.fn()}
        initialPrefill={{
          sourceStoreId: suggestion!.sourceStoreId,
          destStoreId: "branch-a",
          sourceProductId: suggestion!.sourceProductId,
          suggestedQty: 50,
          reason: "Rebalance stock from Branch B (Lekki)",
        }}
      />,
    );

    const qtyInput = (await screen.findByLabelText(/Quantity/i)) as HTMLInputElement;
    expect(qtyInput.value).toBe("50");
  });
  it("suggests a sibling branch's product whose legacy is_active is 0 (A-440)", async () => {
    db.run(`INSERT INTO products (id, store_id, name, reorder_level) VALUES ('p-a', 'branch-a', 'Ciprotab', 10)`);
    db.run(`INSERT INTO products (id, store_id, name, reorder_level, is_active) VALUES ('p-b', 'branch-b', 'Ciprotab', 10, 0)`);
    db.run(
      `INSERT INTO stock_batches (id, store_id, product_id, batch_number, quantity, cost_price, expiry_date, is_active)
       VALUES ('b-b', 'branch-b', 'p-b', 'LOT-B', 60, 100, ?, 1)`,
      [isoDaysOffset(300)],
    );

    const suggestion = (await getSiblingBranchExcessForProducts(["p-a"])).get("p-a");
    expect([suggestion?.sourceProductId, suggestion?.availableQty]).toEqual(["p-b", 60]);
  });

  it("finds the sibling branch's matching product by name or barcode even when that branch stocks many unrelated excess products", async () => {
    db.run(
      `INSERT INTO products (id, store_id, name, strength, barcode, reorder_level) VALUES
         ('p-a1', 'branch-a', 'Ventolin Inhaler', '100mcg', NULL, 10),
         ('p-a2', 'branch-a', 'Coartem', '80/480', '6001', 10),
         ('p-b1', 'branch-b', '  ventolin INHALER ', '100mcg', '9999', 10),
         ('p-b2', 'branch-b', 'Coartem Dispersible', '20/120', '6001', 10)`,
    );
    db.run(
      `INSERT INTO stock_batches (id, store_id, product_id, batch_number, quantity, cost_price, expiry_date, is_active) VALUES
         ('b-b1', 'branch-b', 'p-b1', 'L1', 40, 100, ?, 1),
         ('b-b2', 'branch-b', 'p-b2', 'L2', 60, 100, ?, 1)`,
      [isoDaysOffset(400), isoDaysOffset(30)],
    );
    for (let i = 0; i < 120; i++) {
      db.run(
        `INSERT INTO products (id, store_id, name, reorder_level) VALUES (?, 'branch-b', ?, 5)`,
        [`noise-${i}`, `Unrelated Item ${i}`],
      );
      db.run(
        `INSERT INTO stock_batches (id, store_id, product_id, batch_number, quantity, cost_price, expiry_date, is_active)
         VALUES (?, 'branch-b', ?, 'N', 900, 10, ?, 1)`,
        [`nb-${i}`, `noise-${i}`, isoDaysOffset(10)],
      );
    }

    const rebalances = await getSiblingBranchExcessForProducts(["p-a1", "p-a2"]);
    expect(rebalances.get("p-a1")?.sourceProductId).toBe("p-b1");
    expect(rebalances.get("p-a1")?.availableQty).toBe(40);
    expect(rebalances.get("p-a2")?.sourceProductId).toBe("p-b2");
    expect(rebalances.get("p-a2")?.expiringIn60dQty).toBe(60);
  });
  it("matches a sibling product whose name differs only in the case of an accented letter", async () => {
    db.run(
      `INSERT INTO products (id, store_id, name, strength, reorder_level) VALUES
         ('p-acc-a', 'branch-a', 'paracétamol', '500mg', 10),
         ('p-acc-b', 'branch-b', 'PARACÉTAMOL', '500mg', 10)`,
    );
    db.run(
      `INSERT INTO stock_batches (id, store_id, product_id, batch_number, quantity, cost_price, expiry_date, is_active)
       VALUES ('b-acc', 'branch-b', 'p-acc-b', 'L', 50, 100, ?, 1)`,
      [isoDaysOffset(20)],
    );

    const rebalances = await getSiblingBranchExcessForProducts(["p-acc-a"]);
    expect(rebalances.get("p-acc-a")?.sourceProductId).toBe("p-acc-b");
  });

  it("does not let one product's many sibling variants crowd another product out of the suggestions", async () => {
    db.run(
      `INSERT INTO products (id, store_id, name, strength, reorder_level) VALUES
         ('p-amx', 'branch-a', 'Amoxil', '500mg', 10),
         ('p-zinc', 'branch-a', 'Zinc Tablets', '20mg', 5)`,
    );
    for (let i = 0; i < 12; i++) {
      db.run(
        `INSERT INTO products (id, store_id, name, strength, reorder_level) VALUES (?, 'branch-b', 'Amoxil', ?, 10)`,
        [`amx-${i}`, i === 0 ? "500mg" : `${i}00mg`],
      );
      db.run(
        `INSERT INTO stock_batches (id, store_id, product_id, batch_number, quantity, cost_price, expiry_date, is_active)
         VALUES (?, 'branch-b', ?, 'L', 500, 100, ?, 1)`,
        [`amx-b-${i}`, `amx-${i}`, isoDaysOffset(15)],
      );
    }
    db.run(`INSERT INTO products (id, store_id, name, strength, reorder_level) VALUES ('zinc-b', 'branch-b', 'Zinc Tablets', '20mg', 5)`);
    db.run(
      `INSERT INTO stock_batches (id, store_id, product_id, batch_number, quantity, cost_price, expiry_date, is_active)
       VALUES ('zinc-batch', 'branch-b', 'zinc-b', 'Z', 40, 10, ?, 1)`,
      [isoDaysOffset(400)],
    );

    const rebalances = await getSiblingBranchExcessForProducts(["p-amx", "p-zinc"]);
    expect(rebalances.get("p-amx")?.sourceProductId).toBe("amx-0");
    expect(rebalances.get("p-zinc")?.sourceProductId).toBe("zinc-b");
  });
});
