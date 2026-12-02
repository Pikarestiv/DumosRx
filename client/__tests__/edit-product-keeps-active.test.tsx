import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import initSqlJs, { type Database } from "sql.js";
import type { NewProductPayload, ProductWithDetails } from "@/lib/types/product";

if (!globalThis.ResizeObserver) {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
}
if (!window.matchMedia) {
  window.matchMedia = ((query: string) => ({
    matches: true, media: query, onchange: null, addEventListener: () => {}, removeEventListener: () => {},
    addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

vi.mock("idb-keyval", () => ({ get: vi.fn(() => Promise.resolve(undefined)), set: vi.fn(() => Promise.resolve(undefined)) }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({
    storeType: "retail",
    t: (key: string) => (key === "product" ? "Product" : key),
    storeProfile: { currency: "NGN", uppercase_display_enabled: 0, store_type: "retail", online_store_enabled: 1 },
  }),
}));
vi.mock("@/lib/hooks/use-feature-gate", () => ({
  useFeatureGate: () => ({
    canUseEcommerce: true,
    storefrontEntitlements: { storefront_enabled: true, max_online_products: null },
    getUpgradeMessage: () => "",
    withRestriction: (fn: unknown) => fn,
  }),
}));
vi.mock("@/components/pos/camera-scanner-dialog", () => ({ CameraScannerDialog: () => null }));

import { AddProductDialog } from "@/components/products/add-product-dialog";
import { transformProduct } from "@/components/products/types";
import { saveProductToLocalDb } from "@/lib/hooks/use-save-product-mutation";

const PAST = "2020-01-01";
const FUTURE = "2099-01-01";

describe("saving the product dialog never ties is_active to stock", () => {
  let db: Database;

  beforeAll(async () => {
    const core = await import("@/lib/db/core");
    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    const { runSchemaMigrations, makeSqlJsAdapter } = await import("@/lib/db/schema-migrations");
    await runSchemaMigrations(makeSqlJsAdapter(db));
    core.__setDatabaseForTesting(db);
    core.setActiveStoreId("store-1");
  });

  beforeEach(() => {
    db.run("DELETE FROM products; DELETE FROM categories; DELETE FROM stock_batches;");
  });

  function seedProduct(isActive: number) {
    db.run(
      `INSERT INTO products (id, name, selling_price, reorder_level, is_active, store_id, _deleted) VALUES ('p1', 'paracetamol', 100, 10, ?, 'store-1', 0)`,
      [isActive],
    );
  }

  const storedIsActive = () => db.exec("SELECT is_active FROM products WHERE id = 'p1'")[0]?.values[0]?.[0];

  async function saveThroughDialog(row: Partial<ProductWithDetails> | null, button: RegExp) {
    const payloads: NewProductPayload[] = [];
    const editing = row
      ? transformProduct({ id: "p1", name: "paracetamol", selling_price: 100, reorder_level: 10, ...row } as ProductWithDetails)
      : null;
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
        <AddProductDialog
          open
          onOpenChange={() => {}}
          editingProduct={editing}
          onAddProduct={(payload) => { payloads.push(payload); }}
        />
      </QueryClientProvider>,
    );
    if (!row) {
      for (const [id, value] of [["name", "ibuprofen"], ["sellingPrice", "200"], ["reorderLevel", "5"]]) {
        fireEvent.change(document.getElementById(id) as HTMLInputElement, { target: { value } });
      }
    }
    fireEvent.click(screen.getByRole("button", { name: button }));
    await waitFor(() => expect(payloads).toHaveLength(1));
    await saveProductToLocalDb(payloads[0]);
    return payloads[0];
  }

  it.each([
    ["out of stock", { stock_quantity: 0 }],
    ["low on stock", { stock_quantity: 3 }],
    ["expired", { stock_quantity: 50, expiry_date: PAST }],
  ])("keeps an %s product active after an edit", async (_label, row) => {
    seedProduct(1);
    const payload = await saveThroughDialog(row, /^update product$/i);

    expect(payload.is_active).not.toBe(0);
    expect(storedIsActive()).toBe(1);
  });

  it("keeps a zero-stock product active through Update & Add Another", async () => {
    seedProduct(1);
    await saveThroughDialog({ stock_quantity: 0 }, /update & add another/i);

    expect(storedIsActive()).toBe(1);
  });

  it("leaves a product that was already inactive inactive after an edit", async () => {
    seedProduct(0);
    const payload = await saveThroughDialog({ stock_quantity: 50, expiry_date: FUTURE }, /^update product$/i);

    expect(payload.is_active).not.toBe(1);
    expect(storedIsActive()).toBe(0);
  });

  it("creates a new product active through the column default without writing is_active (A-440)", async () => {
    const payload = await saveThroughDialog(null, /^add product$/i);

    expect("is_active" in payload).toBe(false);
    expect(db.exec("SELECT is_active FROM products WHERE name = 'ibuprofen'")[0]?.values[0]?.[0]).toBe(1);
  });
});
