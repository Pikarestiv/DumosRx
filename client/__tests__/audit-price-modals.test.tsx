import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import initSqlJs, { type Database } from "sql.js";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuditPriceModals } from "@/components/stock-batch/audit-price-modals";
import type { ProductWithDetails } from "@/lib/types/product";

const toastSuccess = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { success: toastSuccess, error: vi.fn(), info: vi.fn(), warning: vi.fn() }),
}));
vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));
vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({
    t: (k: string) => (k === "product" ? "Product" : k),
    storeType: "pharmacy",
    storeProfile: { id: "store-a", currency: "NGN", uppercase_display_enabled: 0 },
    activeStoreId: "store-a",
  }),
}));
vi.mock("@/lib/hooks/use-feature-gate", () => ({
  useFeatureGate: () => ({
    canUseEcommerce: true,
    withRestriction: <T extends (...args: never[]) => unknown>(fn: T) => fn,
    getUpgradeMessage: () => "",
  }),
}));
vi.mock("@/lib/hooks/use-online-listing-cap", () => ({
  useOnlineListingCap: () => ({ cap: null, count: 0, tier: "Growth" }),
}));
vi.mock("@/lib/hooks/use-permissions", () => ({ useHasPermission: () => true }));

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
if (!window.HTMLElement.prototype.scrollIntoView) {
  window.HTMLElement.prototype.scrollIntoView = () => {};
}

const IMMEDIATE_NOTICE = /saved immediately and permanently.*Discard.*not undo/i;

describe("AuditPriceModals", () => {
  let db: Database;
  let core: typeof import("@/lib/db/core");
  let getProductsWithDetails: typeof import("@/lib/db/queries/products").getProductsWithDetails;

  beforeAll(async () => {
    core = await import("@/lib/db/core");
    ({ getProductsWithDetails } = await import("@/lib/db/queries/products"));
    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const { runSchemaMigrations, makeSqlJsAdapter } = await import("@/lib/db/schema-migrations");
    const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    await runSchemaMigrations(makeSqlJsAdapter(db));
    core.__setDatabaseForTesting(db);
  });

  beforeEach(() => {
    cleanup();
    toastSuccess.mockClear();
    core.setActiveStoreId("store-a");
    db.run("DELETE FROM stock_batches; DELETE FROM products;");
    db.run(
      `INSERT INTO products (id, store_id, name, base_unit, selling_price, created_at, updated_at, _deleted)
       VALUES ('p-1', 'store-a', 'Amoxil 500mg', 'Pack', 1800, '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z', 0)`,
    );
    db.run(
      `INSERT INTO stock_batches (id, store_id, product_id, batch_number, quantity, cost_price, is_active, created_at, updated_at, _deleted)
       VALUES ('b-1', 'store-a', 'p-1', 'LOT-1', 20, 1200, 1, '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z', 0)`,
    );
  });

  function renderModals(opts: { costProductId?: string | null; sellingProductId?: string | null; rawProducts: ProductWithDetails[] }) {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
        <AuditPriceModals
          costProductId={opts.costProductId ?? null}
          onCloseCostModal={vi.fn()}
          sellingProductId={opts.sellingProductId ?? null}
          onCloseSellingModal={vi.fn()}
          onSwitchCostToSelling={vi.fn()}
          rawProducts={opts.rawProducts}
          canViewCost
          canEditCost
        />
      </QueryClientProvider>,
    );
  }

  it("does not open the product editor on a blank model when the catalog record is missing", () => {
    renderModals({ sellingProductId: "p-1", rawProducts: [] });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("warns that a selling-price edit saves immediately and is not undone by Discard, and says so again on save", async () => {
    const rawProducts = await getProductsWithDetails();
    renderModals({ sellingProductId: "p-1", rawProducts });

    const notice = await screen.findByRole("note");
    expect(notice.textContent).toMatch(IMMEDIATE_NOTICE);

    fireEvent.click(screen.getByRole("button", { name: "Update Product" }));

    await waitFor(() => expect(toastSuccess).toHaveBeenCalledTimes(1));
    expect(String(toastSuccess.mock.calls[0][0])).toMatch(IMMEDIATE_NOTICE);
  });

  it("warns that a batch cost edit saves immediately and is not undone by Discard, and says so again on save", async () => {
    const rawProducts = await getProductsWithDetails();
    renderModals({ costProductId: "p-1", rawProducts });

    const notice = await screen.findByRole("note");
    expect(notice.textContent).toMatch(IMMEDIATE_NOTICE);

    const costInput = await screen.findByLabelText("New cost price");
    fireEvent.change(costInput, { target: { value: "1300" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(toastSuccess).toHaveBeenCalledTimes(1));
    expect(String(toastSuccess.mock.calls[0][0])).toMatch(IMMEDIATE_NOTICE);
  });
  it("keeps what the user typed when the page re-renders with a fresh but equal product list, and still resets for a different product", async () => {
    db.run(
      `INSERT INTO products (id, store_id, name, base_unit, selling_price, barcode, created_at, updated_at, _deleted)
       VALUES ('p-2', 'store-a', 'Ventolin Inhaler', 'Pack', 4500, '5000158100015', '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z', 0)`,
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    const tree = (sellingProductId: string, rawProducts: ProductWithDetails[]) => (
      <QueryClientProvider client={client}>
        <AuditPriceModals
          costProductId={null}
          onCloseCostModal={vi.fn()}
          sellingProductId={sellingProductId}
          onCloseSellingModal={vi.fn()}
          onSwitchCostToSelling={vi.fn()}
          rawProducts={rawProducts}
          canViewCost
          canEditCost
        />
      </QueryClientProvider>
    );

    const { rerender } = render(tree("p-1", await getProductsWithDetails()));
    const price = (await screen.findByLabelText(/Selling Price/i, { selector: "input" })) as HTMLInputElement;
    expect(price.value).toBe("1800");
    fireEvent.change(price, { target: { value: "2100" } });
    const barcode = screen.getByLabelText(/Barcode \(Optional\)/i) as HTMLInputElement;
    fireEvent.change(barcode, { target: { value: "(01)05000101054321(17)280531(10)B44" } });
    fireEvent.blur(barcode);

    rerender(tree("p-1", await getProductsWithDetails()));

    expect((screen.getByLabelText(/Selling Price/i, { selector: "input" }) as HTMLInputElement).value).toBe("2100");
    expect((screen.getByLabelText(/Barcode \(Optional\)/i) as HTMLInputElement).value).toBe("5000101054321");

    rerender(tree("p-2", await getProductsWithDetails()));

    await waitFor(() =>
      expect((screen.getByLabelText(/Selling Price/i, { selector: "input" }) as HTMLInputElement).value).toBe("4500"),
    );
    expect((screen.getByLabelText(/Barcode \(Optional\)/i) as HTMLInputElement).value).toBe("5000158100015");
  });
});
