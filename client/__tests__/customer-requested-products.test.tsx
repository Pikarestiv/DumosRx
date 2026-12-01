import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import initSqlJs, { type Database } from "sql.js";
import React from "react";
import { Table, TableBody } from "@/components/ui/table";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));

const toastInfoSpy = vi.fn();
const toastSuccessSpy = vi.fn();
const toastErrorSpy = vi.fn();

vi.mock("sonner", () => ({
  toast: {
    info: (...args: unknown[]) => toastInfoSpy(...args),
    success: (...args: unknown[]) => toastSuccessSpy(...args),
    error: (...args: unknown[]) => toastErrorSpy(...args),
  },
}));

vi.mock("@/lib/hooks/use-uppercase-display", () => ({
  useUppercaseDisplay: () => false,
  useUppercaseDisplayClass: () => "",
  useDisplayName: () => (s: string) => s,
  capitalizeWords: (s: string) => s,
}));

if (!window.matchMedia) {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

if (!globalThis.ResizeObserver) {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
}

describe("Customer-linked Requested Products & PO arrival alerts", () => {
  let db: Database;
  let core: typeof import("@/lib/db/core");
  let reqQueries: typeof import("@/lib/db/requested-products-queries");
  let receivePurchaseOrder: typeof import("@/lib/db/procurement-receiving").receivePurchaseOrder;
  let notifyArrivedCustomerRequests: typeof import("@/lib/utils/notify-arrived-requests").notifyArrivedCustomerRequests;
  let RequestItemDialog: typeof import("@/components/pos/request-item-dialog").RequestItemDialog;
  let RequestedProductRow: typeof import("@/components/procurement/requested-product-row").RequestedProductRow;

  beforeAll(async () => {
    core = await import("@/lib/db/core");
    reqQueries = await import("@/lib/db/requested-products-queries");
    const recMod = await import("@/lib/db/procurement-receiving");
    receivePurchaseOrder = recMod.receivePurchaseOrder;
    const notifyMod = await import("@/lib/utils/notify-arrived-requests");
    notifyArrivedCustomerRequests = notifyMod.notifyArrivedCustomerRequests;
    const dialogMod = await import("@/components/pos/request-item-dialog");
    RequestItemDialog = dialogMod.RequestItemDialog;
    const rowMod = await import("@/components/procurement/requested-product-row");
    RequestedProductRow = rowMod.RequestedProductRow;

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
    toastInfoSpy.mockClear();
    toastSuccessSpy.mockClear();
    toastErrorSpy.mockClear();
    db.run("DELETE FROM requested_products;");
    db.run("DELETE FROM _sync_queue;");
    db.run("DELETE FROM purchase_order_items;");
    db.run("DELETE FROM purchase_orders;");
    db.run("DELETE FROM stock_movements;");
    db.run("DELETE FROM stock_batches;");
    db.run("DELETE FROM products;");
    db.run("DELETE FROM customers;");
  });

  it("auto-fills customer phone in RequestItemDialog and persists contact + deposit note to SQLite", async () => {
    db.run(
      `INSERT INTO customers (id, first_name, last_name, phone, created_at, updated_at, _deleted)
       VALUES ('cust-1', 'Mrs.', 'Obi', '08031234567', '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z', 0)`,
    );

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 } },
    });
    const onOpenChange = vi.fn();

    render(
      <QueryClientProvider client={queryClient}>
        <RequestItemDialog
          open={true}
          onOpenChange={onOpenChange}
          initialProductName="Augmentin 625mg"
        />
      </QueryClientProvider>,
    );

    const customerInput = await screen.findByLabelText(/Customer \(Optional\)/i);
    fireEvent.focus(customerInput);
    const obiOption = await screen.findByRole("option", {
      name: /Mrs\. Obi \(08031234567\)/i,
    });
    fireEvent.click(obiOption);
    const phoneInput = screen.getByLabelText(/Customer Phone \(Optional\)/i) as HTMLInputElement;
    expect(phoneInput.value).toBe("08031234567");

    const notesInput = screen.getByLabelText(/Note \/ Deposit \(Optional\)/i);
    fireEvent.change(notesInput, { target: { value: "Paid N5,000 deposit" } });

    fireEvent.click(screen.getByRole("button", { name: /Save Request/i }));

    await waitFor(async () => {
      const saved = await reqQueries.getRequestedProducts("all");
      expect(saved).toHaveLength(1);
      expect(saved[0]).toMatchObject({
        product_name: "Augmentin 625mg",
        requested_by_customer: "Mrs. Obi (08031234567)",
        notes: "Paid N5,000 deposit",
        status: "pending",
      });
    });
  });

  it("upgrades bare customer name with phone on repeat request without duplicating and renders clickable tel link", async () => {
    await reqQueries.logRequestedProduct("Ventolin Inhaler", "Mrs. Obi", 1);
    await reqQueries.logRequestedProduct(
      "Ventolin Inhaler",
      "Mrs. Obi (08031234567)",
      1,
      "Urgent refill",
    );
    await reqQueries.logRequestedProduct(
      "Ventolin Inhaler",
      "Mr. Bello (08099887766)",
      2,
    );

    const rows = await reqQueries.getRequestedProducts("all");
    expect(rows).toHaveLength(1);
    expect(rows[0].requested_by_customer).toBe(
      "Mrs. Obi (08031234567), Mr. Bello (08099887766)",
    );
    expect(rows[0].quantity).toBe(4);

    render(
      <Table>
        <TableBody>
          <RequestedProductRow
            req={rows[0]}
            onMarkAsOrdered={vi.fn()}
            onDelete={vi.fn()}
            onCopy={vi.fn()}
          />
        </TableBody>
      </Table>,
    );

    const obiCallLink = screen.getByRole("link", {
      name: /Call Mrs\. Obi at 08031234567/i,
    });
    expect(obiCallLink.getAttribute("href")).toBe("tel:08031234567");
  });

  it("prompts staff to call waiting customers only for items actually received on a PO", async () => {
    db.run(
      `INSERT INTO products (id, name, selling_price, reorder_level, base_unit, units_per_bulk, created_at, updated_at, _deleted)
       VALUES
         ('prod-arrived', 'Augmentin 625mg', 8500, 5, 'Pack', 1, '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z', 0),
         ('prod-zero', 'Ciprotab 500mg', 3200, 5, 'Pack', 1, '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z', 0),
         ('prod-anon', 'Paracetamol Syrup', 1200, 5, 'Bottle', 1, '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z', 0)`,
    );

    const reqId = await reqQueries.logRequestedProduct(
      "augmentin 625mg",
      "Mrs. Obi (0803 123 4567)",
      2,
      "Paid deposit",
    );
    await reqQueries.markRequestedProductAsOrdered(reqId);
    await reqQueries.logRequestedProduct(
      "Ciprotab 500mg",
      "Chief Ade (08022223333)",
      1,
    );
    await reqQueries.logRequestedProduct("Paracetamol Syrup", undefined, 3);

    db.run(
      `INSERT INTO purchase_orders (id, status, type, total_amount, payment_status, amount_paid, created_at, updated_at, _deleted)
       VALUES ('po-100', 'sent', 'standard', 11700, 'unpaid', 0, '2026-11-20T10:00:00Z', '2026-11-20T10:00:00Z', 0)`,
    );
    db.run(
      `INSERT INTO purchase_order_items (id, po_id, product_id, bulk_quantity, quantity_received, units_per_bulk, unit_cost, subtotal, created_at, updated_at, _deleted)
       VALUES
         ('poi-1', 'po-100', 'prod-arrived', 5, 0, 1, 6000, 30000, '2026-11-20T10:00:00Z', '2026-11-20T10:00:00Z', 0),
         ('poi-2', 'po-100', 'prod-zero', 5, 0, 1, 2000, 10000, '2026-11-20T10:00:00Z', '2026-11-20T10:00:00Z', 0),
         ('poi-3', 'po-100', 'prod-anon', 5, 0, 1, 800, 4000, '2026-11-20T10:00:00Z', '2026-11-20T10:00:00Z', 0)`,
    );

    const receivedPayload = [
      { po_item_id: "poi-1", quantity: 5, product_id: "prod-arrived" },
      { po_item_id: "poi-2", quantity: 0, product_id: "prod-zero" },
      { po_item_id: "poi-3", quantity: 5, product_id: "prod-anon" },
    ];

    const status = await receivePurchaseOrder("po-100", receivedPayload);
    expect(status).toBe("partially_received");

    const matches = await notifyArrivedCustomerRequests("po-100", receivedPayload);
    expect(matches.map((m) => m.productName).sort()).toEqual(["Paracetamol Syrup", "augmentin 625mg"]);

    expect(toastInfoSpy).toHaveBeenCalledTimes(1);
    const [headline, opts] = toastInfoSpy.mock.calls[0] as [
      string,
      { description?: string; action?: { label: string } },
    ];
    expect(headline).toMatch(/Call Mrs\. Obi \(0803 123 4567\).*augmentin 625mg just arrived/i);
    expect(opts.description).toMatch(/Paid deposit/i);
    expect(opts.action?.label).toBe("Call");
  });
  it("alerts once per request: a second receipt of the same product does not repeat the call prompt", async () => {
    db.run(
      `INSERT INTO products (id, name, barcode, selling_price, reorder_level, base_unit, units_per_bulk, created_at, updated_at, _deleted)
       VALUES ('prod-a', 'Augmentin 625mg', '5012345678900', 8500, 5, 'Pack', 1, '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z', 0)`,
    );
    await reqQueries.logRequestedProduct("Augmentin 625mg", "Mrs. Obi (08031234567)", 1);
    db.run(
      `INSERT INTO purchase_orders (id, status, type, total_amount, payment_status, amount_paid, created_at, updated_at, _deleted)
       VALUES ('po-1', 'sent', 'standard', 0, 'unpaid', 0, '2026-11-20T10:00:00Z', '2026-11-20T10:00:00Z', 0),
              ('po-2', 'sent', 'standard', 0, 'unpaid', 0, '2026-11-21T10:00:00Z', '2026-11-21T10:00:00Z', 0)`,
    );
    db.run(
      `INSERT INTO purchase_order_items (id, po_id, product_id, bulk_quantity, quantity_received, units_per_bulk, unit_cost, subtotal, created_at, updated_at, _deleted)
       VALUES ('poi-a1', 'po-1', 'prod-a', 5, 0, 1, 6000, 30000, '2026-11-20T10:00:00Z', '2026-11-20T10:00:00Z', 0),
              ('poi-a2', 'po-2', 'prod-a', 5, 0, 1, 6000, 30000, '2026-11-21T10:00:00Z', '2026-11-21T10:00:00Z', 0)`,
    );

    const first = [{ po_item_id: "poi-a1", quantity: 5, product_id: "prod-a" }];
    await receivePurchaseOrder("po-1", first);
    expect(await notifyArrivedCustomerRequests("po-1", first)).toHaveLength(1);
    expect(toastInfoSpy).toHaveBeenCalledTimes(1);

    const [saved] = await reqQueries.getRequestedProducts("all");
    expect(saved.status).toBe("arrived");
    expect(await reqQueries.getRequestedProducts("pending")).toHaveLength(0);

    const second = [{ po_item_id: "poi-a2", quantity: 5, product_id: "prod-a" }];
    await receivePurchaseOrder("po-2", second);
    expect(await notifyArrivedCustomerRequests("po-2", second)).toHaveLength(0);
    expect(toastInfoSpy).toHaveBeenCalledTimes(1);

    await reqQueries.logRequestedProduct("Augmentin 625mg", "Mr. Bello (08099887766)", 1);
    const rows = await reqQueries.getRequestedProducts("all");
    expect(rows.map((r) => r.status).sort()).toEqual(["arrived", "pending"]);
  });

  it("marks a received request Arrived even when nobody left a contact to call, without a call prompt", async () => {
    db.run(
      `INSERT INTO products (id, name, selling_price, reorder_level, base_unit, units_per_bulk, created_at, updated_at, _deleted)
       VALUES ('prod-anon', 'Paracetamol Syrup', 1200, 5, 'Bottle', 1, '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z', 0)`,
    );
    await reqQueries.logRequestedProduct("Paracetamol Syrup", undefined, 3);
    db.run(
      `INSERT INTO purchase_orders (id, status, type, total_amount, payment_status, amount_paid, created_at, updated_at, _deleted)
       VALUES ('po-anon', 'sent', 'standard', 0, 'unpaid', 0, '2026-11-20T10:00:00Z', '2026-11-20T10:00:00Z', 0)`,
    );
    db.run(
      `INSERT INTO purchase_order_items (id, po_id, product_id, bulk_quantity, quantity_received, units_per_bulk, unit_cost, subtotal, created_at, updated_at, _deleted)
       VALUES ('poi-anon', 'po-anon', 'prod-anon', 3, 0, 1, 800, 2400, '2026-11-20T10:00:00Z', '2026-11-20T10:00:00Z', 0)`,
    );
    const received = [{ po_item_id: "poi-anon", quantity: 3, product_id: "prod-anon" }];
    await receivePurchaseOrder("po-anon", received);

    await notifyArrivedCustomerRequests("po-anon", received);

    expect(toastInfoSpy).not.toHaveBeenCalled();
    const [row] = await reqQueries.getRequestedProducts("all");
    expect(row.status).toBe("arrived");
  });

  it("matches requests typed with different case, extra spaces, or the product barcode", async () => {
    db.run(
      `INSERT INTO products (id, name, barcode, selling_price, reorder_level, base_unit, units_per_bulk, created_at, updated_at, _deleted)
       VALUES ('prod-v', 'Ventolin Inhaler 100mcg', '5000158100015', 4500, 5, 'Pack', 1, '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z', 0)`,
    );
    await reqQueries.logRequestedProduct("  VENTOLIN   inhaler 100MCG ", "Mrs. Obi (08031234567)", 1);
    await reqQueries.logRequestedProduct("5000158100015", "Chief Ade (08022223333)", 1);
    await reqQueries.logRequestedProduct("Ventolin Syrup", "Mr. Bello (08099887766)", 1);
    db.run(
      `INSERT INTO purchase_orders (id, status, type, total_amount, payment_status, amount_paid, created_at, updated_at, _deleted)
       VALUES ('po-v', 'sent', 'standard', 0, 'unpaid', 0, '2026-11-20T10:00:00Z', '2026-11-20T10:00:00Z', 0)`,
    );
    db.run(
      `INSERT INTO purchase_order_items (id, po_id, product_id, bulk_quantity, quantity_received, units_per_bulk, unit_cost, subtotal, created_at, updated_at, _deleted)
       VALUES ('poi-v', 'po-v', 'prod-v', 2, 0, 1, 3000, 6000, '2026-11-20T10:00:00Z', '2026-11-20T10:00:00Z', 0)`,
    );
    const received = [{ po_item_id: "poi-v", quantity: 2, product_id: "prod-v" }];
    await receivePurchaseOrder("po-v", received);

    const matches = await notifyArrivedCustomerRequests("po-v", received);
    expect(matches.map((m) => m.contacts[0].name).sort()).toEqual(["Chief Ade", "Mrs. Obi"]);
  });

  it("never lets a merged contact list grow past the server's 255-character column, dropping the oldest whole contacts", async () => {
    for (let i = 0; i < 20; i++) {
      await reqQueries.logRequestedProduct(
        "Insulin Pen",
        `Customer Number ${String(i).padStart(2, "0")} (0803000${String(i).padStart(4, "0")})`,
        1,
      );
    }
    const [row] = await reqQueries.getRequestedProducts("all");
    const stored = row.requested_by_customer ?? "";
    expect(stored.length).toBeLessThanOrEqual(255);
    expect(stored).toContain("Customer Number 19 (08030000019)");
    expect(stored).not.toContain("Customer Number 00 ");
    for (const part of stored.split(", ")) {
      expect(part).toMatch(/^Customer Number \d{2} \(0803000\d{4}\)$/);
    }
    expect(row.request_count).toBe(20);
  });

  it("caps a contact list already stored over 255 characters the next time requests are read, and queues the fix for push", async () => {
    const legacy = Array.from({ length: 20 }, (_, i) => `Old Customer ${String(i).padStart(2, "0")} (0803000${String(i).padStart(4, "0")})`).join(", ");
    expect(legacy.length).toBeGreaterThan(255);
    db.run(
      `INSERT INTO requested_products (id, product_name, requested_by_customer, request_count, quantity, status, created_at, updated_at, _deleted)
       VALUES ('legacy-1', 'Insulin Pen', ?, 20, 20, 'pending', '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z', 0)`,
      [legacy],
    );

    const [row] = await reqQueries.getRequestedProducts("all");
    expect((row.requested_by_customer ?? "").length).toBeLessThanOrEqual(255);
    expect(row.requested_by_customer).toContain("Old Customer 19 (08030000019)");

    const stored = db.exec("SELECT requested_by_customer FROM requested_products WHERE id = 'legacy-1'")[0].values[0][0] as string;
    expect(stored).toBe(row.requested_by_customer);
    const queued = db.exec("SELECT payload FROM _sync_queue WHERE table_name = 'requested_products' AND record_id = 'legacy-1'");
    expect(queued[0]?.values.some(([payload]) => String(payload).includes("Old Customer 19"))).toBe(true);
  });

  it("caps a single over-long contact on insert without leaving a broken phone fragment", async () => {
    const longName = "A".repeat(300);
    await reqQueries.logRequestedProduct("Insulin Pen", longName, 1);
    const [row] = await reqQueries.getRequestedProducts("all");
    expect((row.requested_by_customer ?? "").length).toBeLessThanOrEqual(255);
    expect(row.requested_by_customer?.endsWith("…")).toBe(true);
  });
});
