import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import initSqlJs, { type Database } from "sql.js";
import type { Product } from "@/components/products/types";

if (!globalThis.ResizeObserver) {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
}
if (!window.matchMedia) {
  window.matchMedia = ((query: string) => ({
    matches: true,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/db/queries/products", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/db/queries/products")>();
  return {
    ...actual,
    getProductList: () => Promise.resolve([]),
    getSupplierNames: () => Promise.resolve([]),
  };
});
vi.mock("@/lib/db/queries/categories", () => ({ getCategoryList: () => Promise.resolve([]) }));
vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({
    storeType: "restaurant",
    storeProfile: { currency: "NGN", store_type: "restaurant" },
    t: (key: string) => (key === "product" ? "Menu item" : key === "category" ? "Menu section" : key),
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
import { emptyProductForm } from "@/components/products/add-product-form-state";

function makeMenuItem(overrides: Partial<Product> = {}): Product {
  return {
    ...emptyProductForm(),
    id: "p1",
    name: "Deluxe Burger",
    category: "Burgers",
    sellingPrice: 4500,
    reorderLevel: 5,
    stockQuantity: 0,
    status: "active",
    showOnline: true,
    trackStock: false,
    isAddon: false,
    ...overrides,
  };
}

describe("menu item add-on copy & apply shortcuts", () => {
  let db: Database;

  beforeAll(async () => {
    window.HTMLElement.prototype.hasPointerCapture ??= () => false;
    window.HTMLElement.prototype.scrollIntoView ??= () => {};
    localStorage.setItem("dumosrx_product_form_details_open", "1");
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
    db.run("DELETE FROM product_addons; DELETE FROM products; DELETE FROM categories; DELETE FROM _sync_queue;");
    db.run("INSERT INTO categories (id, name, store_id, is_active, _deleted) VALUES ('cat-burgers', 'Burgers', 'store-1', 1, 0)");
    db.run("INSERT INTO categories (id, name, store_id, is_active, _deleted) VALUES ('cat-tacos', 'Tacos', 'store-1', 1, 0)");
    db.run(
      "INSERT INTO products (id, name, selling_price, category_id, is_addon, is_active, store_id, _deleted) VALUES ('a1', 'extra patty', 1000, 'cat-burgers', 1, 1, 'store-1', 0)",
    );
    db.run(
      "INSERT INTO products (id, name, selling_price, category_id, is_addon, is_active, store_id, _deleted) VALUES ('a2', 'smoked bacon', 600, NULL, 1, 1, 'store-1', 0)",
    );
    db.run(
      "INSERT INTO products (id, name, selling_price, category_id, is_addon, is_active, store_id, _deleted) VALUES ('a4', 'old sauce', 300, NULL, 1, 1, 'store-1', 0)",
    );
  });

  function renderDialog(editingProduct?: Product, onAddProduct = vi.fn()) {
    localStorage.setItem("dumosrx_product_form_details_open", "1");
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
        <AddProductDialog open onOpenChange={() => {}} editingProduct={editingProduct} onAddProduct={onAddProduct} />
      </QueryClientProvider>,
    );
    return onAddProduct;
  }

  it("copies add-on links with price_override and order from another menu item", async () => {
    db.run(
      "INSERT INTO products (id, name, selling_price, category_id, is_addon, is_active, store_id, _deleted) VALUES ('p-template', 'classic burger', 3500, 'cat-burgers', 0, 1, 'store-1', 0)",
    );
    db.run(
      "INSERT INTO products (id, name, selling_price, category_id, is_addon, is_active, store_id, _deleted) VALUES ('p-self', 'deluxe burger', 4500, 'cat-burgers', 0, 1, 'store-1', 0)",
    );
    db.run(
      "INSERT INTO product_addons (id, store_id, parent_product_id, addon_product_id, price_override, sort_order, _deleted) VALUES ('pa-t1', 'store-1', 'p-template', 'a1', 800, 0, 0)",
    );
    db.run(
      "INSERT INTO product_addons (id, store_id, parent_product_id, addon_product_id, price_override, sort_order, _deleted) VALUES ('pa-t2', 'store-1', 'p-template', 'a2', NULL, 1, 0)",
    );

    const onAddProduct = renderDialog(makeMenuItem({ id: "p-self", name: "deluxe burger" }));

    const copyPicker = await screen.findByLabelText(/copy add-ons from another item/i);
    fireEvent.click(copyPicker);
    fireEvent.click(await screen.findByRole("option", { name: /classic burger/i }));

    const overrideInput = (await screen.findByLabelText(/price override for extra patty/i)) as HTMLInputElement;
    expect(overrideInput.value).toBe("800");
    expect(screen.getByLabelText(/price override for smoked bacon/i)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Update Menu item" }));
    await waitFor(() => expect(onAddProduct).toHaveBeenCalled());
    expect(onAddProduct.mock.calls[0][0].addons).toEqual([
      { addon_product_id: "a1", price_override: 800, sort_order: 0 },
      { addon_product_id: "a2", price_override: null, sort_order: 1 },
    ]);
  });

  it("applies current add-ons to non-addon items in the same menu section after AlertDialog confirmation", async () => {
    const confirmSpy = vi.spyOn(window, "confirm");
    db.run(
      "INSERT INTO products (id, name, selling_price, category_id, is_addon, is_active, store_id, _deleted) VALUES ('p1', 'classic burger', 3500, 'cat-burgers', 0, 1, 'store-1', 0)",
    );
    db.run(
      "INSERT INTO products (id, name, selling_price, category_id, is_addon, is_active, store_id, _deleted) VALUES ('p2', 'double burger', 5000, 'cat-burgers', 0, 1, 'store-1', 0)",
    );
    db.run(
      "INSERT INTO products (id, name, selling_price, category_id, is_addon, is_active, store_id, _deleted) VALUES ('p3', 'beef taco', 2800, 'cat-tacos', 0, 1, 'store-1', 0)",
    );
    db.run(
      "INSERT INTO product_addons (id, store_id, parent_product_id, addon_product_id, price_override, sort_order, _deleted) VALUES ('pa-p1', 'store-1', 'p1', 'a1', 750, 0, 0)",
    );
    db.run(
      "INSERT INTO product_addons (id, store_id, parent_product_id, addon_product_id, price_override, sort_order, _deleted) VALUES ('pa-p2-deleted', 'store-1', 'p2', 'a1', 900, 0, 1)",
    );
    db.run(
      "INSERT INTO product_addons (id, store_id, parent_product_id, addon_product_id, price_override, sort_order, _deleted) VALUES ('pa-p2-old', 'store-1', 'p2', 'a4', 250, 0, 0)",
    );

    renderDialog(makeMenuItem({ id: "p1", name: "classic burger", category: "Burgers" }));

    await screen.findByLabelText(/price override for extra patty/i);
    fireEvent.click(screen.getByRole("button", { name: /apply to menu section/i }));

    expect(confirmSpy).not.toHaveBeenCalled();
    expect(await screen.findByRole("alertdialog")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /apply add-ons/i }));

    await waitFor(() => {
      const p2Active = db.exec(
        "SELECT id, addon_product_id, price_override, _deleted FROM product_addons WHERE parent_product_id = 'p2' ORDER BY id ASC",
      )[0]?.values;
      expect(p2Active).toEqual([
        ["pa-p2-deleted", "a1", 750, 0],
        ["pa-p2-old", "a4", 250, 1],
      ]);
    });

    const p3Count = db.exec("SELECT COUNT(*) FROM product_addons WHERE parent_product_id = 'p3'")[0].values[0][0];
    const a1SelfCount = db.exec("SELECT COUNT(*) FROM product_addons WHERE parent_product_id = 'a1'")[0].values[0][0];
    expect(p3Count).toBe(0);
    expect(a1SelfCount).toBe(0);
  });
});
