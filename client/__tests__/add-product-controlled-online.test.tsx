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
    matches: true, media: query, onchange: null, addEventListener: () => {}, removeEventListener: () => {},
    addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

vi.mock("idb-keyval", () => ({ get: vi.fn(() => Promise.resolve(undefined)), set: vi.fn(() => Promise.resolve(undefined)) }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/lib/db/queries/products", () => ({ getProductList: () => Promise.resolve([]), getSupplierNames: () => Promise.resolve([]) }));
vi.mock("@/lib/db/queries/categories", () => ({ getCategoryList: () => Promise.resolve([]) }));
vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({
    storeType: "pharmacy",
    t: (key: string) => (key === "product" ? "Product" : key),
    storeProfile: { currency: "NGN", uppercase_display_enabled: 0, store_type: "pharmacy", online_store_enabled: 1 },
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

describe("A-440: a controlled product cannot be shown online", () => {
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
    db.run("DELETE FROM products");
  });

  async function open(editingProduct?: Product) {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
        <AddProductDialog open onOpenChange={() => {}} onAddProduct={vi.fn()} editingProduct={editingProduct} />
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole("button", { name: /additional details/i }));
    return screen.getByRole("switch", { name: /list on online store/i });
  }

  it("turns Show Online off and locks it with a reason when the product is marked controlled", async () => {
    const toggle = await open();
    expect(toggle.getAttribute("aria-checked")).toBe("true");

    fireEvent.click(screen.getByRole("switch", { name: /controlled substance/i }));

    await waitFor(() => expect(toggle.getAttribute("aria-checked")).toBe("false"));
    expect((toggle as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/controlled substances can't be sold in your online store/i)).toBeTruthy();
  });

  it("opens an already-controlled product with Show Online off even if it was stored on", async () => {
    const toggle = await open({ ...emptyProductForm(), id: "p1", name: "Tramadol", isControlled: true, showOnline: true });

    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect((toggle as HTMLButtonElement).disabled).toBe(true);
  });

  it("leaves Show Online usable for a product that is not controlled", async () => {
    const toggle = await open({ ...emptyProductForm(), id: "p2", name: "Panadol", isControlled: false, showOnline: false });

    expect((toggle as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-checked")).toBe("true");
  });
});
