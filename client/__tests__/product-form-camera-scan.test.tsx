import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import initSqlJs, { type Database } from "sql.js";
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

const env = vi.hoisted(() => ({ storeType: "restaurant", maxOnlineProducts: null as number | null }));

vi.mock("idb-keyval", () => ({ get: vi.fn(() => Promise.resolve(undefined)), set: vi.fn(() => Promise.resolve(undefined)) }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/db/queries/products", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db/queries/products")>()),
  getProductList: () => Promise.resolve([]),
  getSupplierNames: () => Promise.resolve([]),
}));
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
    storefrontEntitlements: { storefront_enabled: true, max_online_products: env.maxOnlineProducts },
    getUpgradeMessage: () => "",
    withRestriction: (fn: unknown) => fn,
  }),
}));
vi.mock("@/lib/utils/barcode-product-lookup", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/utils/barcode-product-lookup")>()),
  lookupBarcodeMetadata: () => Promise.resolve(null),
}));
vi.mock("@/components/scanner/barcode-camera", () => import("./helpers/barcode-camera-stand-in"));

import { AddProductDialog } from "@/components/products/add-product-dialog";

describe("product form camera scan", () => {
  let db: Database;

  beforeAll(async () => {
    window.HTMLElement.prototype.hasPointerCapture ??= () => false;
    window.HTMLElement.prototype.scrollIntoView ??= () => {};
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
    env.storeType = "pharmacy";
    localStorage.clear();
    Object.defineProperty(navigator, "permissions", { configurable: true, value: undefined });
    db.run("DELETE FROM products;");
  });

  it("fills the barcode from a camera read and closes the scanner", async () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
        <AddProductDialog open onOpenChange={() => {}} onAddProduct={vi.fn()} />
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Scan barcode" }));
    fireEvent.click(await screen.findByRole("button", { name: "Enable Camera" }));
    fireEvent.change(screen.getByLabelText("camera feed"), { target: { value: "6151100012345" } });

    expect(screen.queryByLabelText("camera feed")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /more details/i }));
    await waitFor(() => expect((screen.getByLabelText("Barcode") as HTMLInputElement).value).toBe("6151100012345"));
  });
});
