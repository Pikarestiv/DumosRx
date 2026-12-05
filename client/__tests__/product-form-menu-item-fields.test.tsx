import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import initSqlJs from "sql.js";
import type { Product } from "@/components/products/types";
import type { StoreType } from "@/lib/constants/store-types";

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

const env = vi.hoisted(() => ({ storeType: "restaurant" }));

vi.mock("idb-keyval", () => ({ get: vi.fn(() => Promise.resolve(undefined)), set: vi.fn(() => Promise.resolve(undefined)) }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/lib/db/queries/products", () => ({ getProductList: () => Promise.resolve([]), getSupplierNames: () => Promise.resolve([]) }));
vi.mock("@/lib/db/queries/categories", () => ({ getCategoryList: () => Promise.resolve([]) }));
vi.mock("@/lib/context/store-context", async () => {
  const { terminology } = await import("@/lib/context/store-terminology");
  return {
    useStore: () => ({
      storeType: env.storeType,
      t: (key: string) => terminology(env.storeType as StoreType)[key] || key,
      storeProfile: { currency: "NGN", uppercase_display_enabled: 0, store_type: env.storeType, online_store_enabled: 1 },
    }),
  };
});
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

const pizza = (overrides: Partial<Product> = {}): Product => ({
  ...emptyProductForm(),
  id: "p1",
  name: "margherita",
  strength: "Medium",
  sellingPrice: 4500,
  reorderLevel: 1,
  ...overrides,
});

describe("product form menu-item fields", () => {
  beforeAll(async () => {
    const core = await import("@/lib/db/core");
    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    const db = new SQL.Database();
    db.run(SCHEMA_SQL);
    const { runSchemaMigrations, makeSqlJsAdapter } = await import("@/lib/db/schema-migrations");
    await runSchemaMigrations(makeSqlJsAdapter(db));
    core.__setDatabaseForTesting(db);
    core.setActiveStoreId("store-1");
  });

  beforeEach(() => {
    env.storeType = "restaurant";
  });

  async function open(editingProduct?: Product, onAddProduct = vi.fn()) {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
        <AddProductDialog open onOpenChange={() => {}} onAddProduct={onAddProduct} editingProduct={editingProduct} />
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole("button", { name: /additional details/i }));
    return onAddProduct;
  }

  const trackStock = () => screen.queryByRole("switch", { name: /track stock/i });
  const sizeGroup = () => screen.queryByLabelText(/part of a size group/i);

  it("a restaurant shows Size, Track stock and the size group", async () => {
    await open();

    expect(screen.getByLabelText(/^size$/i)).toBeTruthy();
    expect(trackStock()?.getAttribute("aria-checked")).toBe("true");
    expect(sizeGroup()).toBeTruthy();
  });

  it("a restaurant calls the product a menu item and the category a menu section", async () => {
    await open();

    expect(screen.getByRole("button", { name: "Add Menu item" })).toBeTruthy();
    expect(screen.getByText("Menu section")).toBeTruthy();
    expect(screen.getByText("Menu item Name *")).toBeTruthy();
  });

  it("a pharmacy shows Strength / Size and neither the switch nor the group", async () => {
    env.storeType = "pharmacy";
    await open();

    expect(screen.getByLabelText(/strength \/ size/i)).toBeTruthy();
    expect(trackStock()).toBeNull();
    expect(sizeGroup()).toBeNull();
  });

  it("a fashion store shows the size group but not Track stock", async () => {
    env.storeType = "fashion";
    await open();

    expect(sizeGroup()).toBeTruthy();
    expect(trackStock()).toBeNull();
  });

  it("shows Track stock in any store type while the product is untracked, so it can be turned back on", async () => {
    env.storeType = "general";
    await open(pizza({ trackStock: false }));

    expect(trackStock()?.getAttribute("aria-checked")).toBe("false");
  });

  it("disables turning tracking off while the product has stock on hand", async () => {
    await open(pizza({ stockQuantity: 5 }));

    expect((trackStock() as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/sell or adjust the remaining stock to zero first/i)).toBeTruthy();
  });

  it("saves an untracked item with its size group and never sends is_addon", async () => {
    const onAddProduct = await open(pizza());

    fireEvent.click(trackStock() as HTMLElement);
    fireEvent.change(sizeGroup() as HTMLElement, { target: { value: "Margherita" } });
    fireEvent.click(screen.getByRole("button", { name: "Update Menu item" }));

    await waitFor(() => expect(onAddProduct).toHaveBeenCalled());
    const payload = onAddProduct.mock.calls[0][0];
    expect(payload).toMatchObject({ id: "p1", track_stock: 0, variant_group: "Margherita" });
    expect(payload).not.toHaveProperty("is_addon");
  });

  it("saves a tracked item with track_stock left NULL", async () => {
    const onAddProduct = await open(pizza({ trackStock: false }));

    fireEvent.click(trackStock() as HTMLElement);
    fireEvent.click(screen.getByRole("button", { name: "Update Menu item" }));

    await waitFor(() => expect(onAddProduct).toHaveBeenCalled());
    expect(onAddProduct.mock.calls[0][0]).toMatchObject({ track_stock: null });
  });
});
