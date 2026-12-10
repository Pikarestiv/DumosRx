import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import initSqlJs, { type Database } from "sql.js";
import type { POSProduct } from "@/lib/types/product";
import type { StoreType } from "@/lib/constants/store-types";

const toasts = vi.hoisted(() => ({ error: [] as string[], warning: [] as string[] }));
const env = vi.hoisted(() => ({ storeType: "restaurant" as string, permissions: new Set<string>() }));

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), {
    success: vi.fn(),
    info: vi.fn(),
    error: (message: string) => toasts.error.push(message),
    warning: (message: string) => toasts.warning.push(message),
  }),
}));

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));

vi.mock("@/lib/context/store-context", async () => {
  const { terminology } = await import("@/lib/context/store-terminology");
  return {
    useStore: () => ({
      vatPercentage: 0,
      storeProfile: { uppercase_display_enabled: 0, allow_sale_without_stock: 0 },
      t: (key: string) => terminology(env.storeType as StoreType)[key] || key,
    }),
  };
});

vi.mock("@/lib/hooks/use-feature-gate", () => ({
  useFeatureGate: () => ({ canUseLoyaltyProgram: false, canSellWithoutStock: false }),
  isSaleWithoutStockEnabled: () => false,
}));

vi.mock("@/lib/hooks/use-permissions", () => ({
  useHasPermission: (key: string) => env.permissions.has(key),
}));

import { usePOSCart, clearPOSCartStorage } from "@/lib/hooks/use-pos-cart";
import { usePOSAddToCart } from "@/lib/hooks/use-pos-add-to-cart";
import { usePOSScan } from "@/lib/hooks/use-pos-scan";
import { POSProductCard, type GroupedProduct } from "@/components/pos/pos-product-card";
import { BarcodeDisambiguationDialog } from "@/components/pos/barcode-disambiguation-dialog";

const item = (overrides: Partial<POSProduct>): POSProduct => ({
  id: "pizza",
  name: "chicken pizza",
  generic_name: "",
  strength: "Medium",
  unit_price: 4500,
  stock: 0,
  reorder_level: 5,
  barcode: "111",
  ...overrides,
});

function usePosHarness(products: POSProduct[]) {
  const cart = usePOSCart(products);
  const adding = usePOSAddToCart({
    cart: cart.cart,
    addToCart: cart.addToCart,
    isPrescriptionLocked: false,
    canSellWithoutStock: false,
    setSearchTerm: () => {},
  });
  const scan = usePOSScan({ products, searchTerm: "", setSearchTerm: () => {}, addToCart: adding.handleAddToCart });
  return { ...cart, ...adding, ...scan };
}

const harness = (products: POSProduct[]) =>
  renderHook(({ list }) => usePosHarness(list), { initialProps: { list: products } });

describe("till cart and menu-item availability", () => {
  beforeEach(() => {
    toasts.error.length = 0;
    toasts.warning.length = 0;
    env.storeType = "restaurant";
    clearPOSCartStorage();
  });

  it("adds an untracked item at zero stock without opening the spot-source dialog", () => {
    const pizza = item({ track_stock: false, is_available: true });
    const { result } = harness([pizza]);

    act(() => result.current.handleAddToCart(pizza));
    expect(result.current.spotSourceProduct).toBeNull();
    expect(result.current.cart[0]?.quantity).toBe(1);

    act(() => result.current.updateQuantity("pizza", 20));
    act(() => result.current.updateSpotSourcing("pizza", null));

    expect(result.current.cart.map((line) => [line.id, line.quantity])).toEqual([["pizza", 20]]);
    expect(toasts.error).toEqual([]);
    expect(toasts.warning).toEqual([]);
  });

  it("adds a scanned barcode of an untracked item", () => {
    const pizza = item({ track_stock: false });
    const { result } = harness([pizza]);

    act(() => result.current.handleScanSuccess("111"));

    expect(result.current.spotSourceProduct).toBeNull();
    expect(result.current.cart[0]?.id).toBe("pizza");
  });

  it.each([
    ["restaurant", "chicken pizza", "Chicken Pizza is sold out"],
    ["hardware", "hammer", "Hammer is unavailable right now"],
  ])("refuses an unavailable %s item even with stock", (storeType, name, message) => {
    env.storeType = storeType;
    const product = item({ name, stock: 10, is_available: false });
    const { result } = harness([product]);

    act(() => result.current.handleAddToCart(product));

    expect(result.current.cart).toEqual([]);
    expect(result.current.spotSourceProduct).toBeNull();
    expect(toasts.error).toEqual([message]);
  });

  it("refuses an unavailable untracked item", () => {
    const pizza = item({ track_stock: false, is_available: false });
    const { result } = harness([pizza]);

    act(() => result.current.handleAddToCart(pizza));

    expect(result.current.cart).toEqual([]);
    expect(toasts.error).toEqual(["Chicken Pizza is sold out"]);
  });

  it("refuses raising the quantity of a line once the item is unavailable, but still lets it drop", () => {
    const pizza = item({ track_stock: false });
    const { result, rerender } = harness([pizza]);
    act(() => result.current.handleAddToCart(pizza));
    act(() => result.current.updateQuantity("pizza", 3));

    rerender({ list: [{ ...pizza, is_available: false }] });
    act(() => result.current.updateQuantity("pizza", 4));
    act(() => result.current.handleAddToCart({ ...pizza, is_available: false }));
    expect(result.current.cart[0]?.quantity).toBe(3);
    expect(toasts.error).toEqual(["Chicken Pizza is sold out", "Chicken Pizza is sold out"]);

    act(() => result.current.updateQuantity("pizza", 2));
    expect(result.current.cart[0]?.quantity).toBe(2);
  });

  it("refuses adding an unavailable item as spot-sourced", () => {
    const pizza = item({ is_available: false });
    const { result } = harness([pizza]);

    act(() => result.current.addToCart(pizza, { isSpotSourced: true, sourcingCost: 2000 }));

    expect(result.current.cart).toEqual([]);
    expect(toasts.error).toEqual(["Chicken Pizza is sold out"]);
  });

  it("a tracked item at zero stock that is available still opens the spot-source dialog", () => {
    env.storeType = "pharmacy";
    const panadol = item({ id: "panadol", name: "panadol", stock: 0 });
    const { result } = harness([panadol]);

    act(() => result.current.handleAddToCart(panadol));

    expect(result.current.spotSourceProduct?.id).toBe("panadol");
    expect(result.current.cart).toEqual([]);
  });
});

describe("POS card availability label and sold-out toggle", () => {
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
    core.setActiveStoreId(null);
  });

  beforeEach(() => {
    env.storeType = "restaurant";
    env.permissions = new Set(["view_stock_quantities"]);
    db.run(`DELETE FROM products; DELETE FROM audit_logs; DELETE FROM _sync_queue;`);
    db.run(`INSERT INTO products (id, name, selling_price, _synced) VALUES ('pizza', 'chicken pizza', 4500, 1)`);
  });

  const renderCard = (overrides: Partial<POSProduct>) =>
    render(
      <POSProductCard
        product={{ ...item(overrides), posGroup: "standard" } as GroupedProduct}
        addToCart={() => {}}
      />,
    );

  const tile = () => screen.getByRole("button", { name: /chicken pizza/i });

  it("an untracked item at 0 stock reads Available and is not greyed", () => {
    renderCard({ track_stock: false, is_available: true, stock: 0 });

    expect(screen.getByText("Available")).toBeTruthy();
    expect(screen.queryByText(/out of stock/i)).toBeNull();
    expect(tile().getAttribute("aria-disabled")).toBeNull();
  });

  it.each([
    ["restaurant", "Sold out"],
    ["hardware", "Unavailable"],
  ])("a %s item with 10 in stock marked unavailable reads %s and is greyed", (storeType, label) => {
    env.storeType = storeType;
    renderCard({ stock: 10, is_available: false });

    expect(screen.getByText(label)).toBeTruthy();
    expect(screen.queryByText("10 left")).toBeNull();
    expect(tile().getAttribute("aria-disabled")).toBe("true");
  });

  it("a tracked available item at 0 stock still reads Out of stock", () => {
    renderCard({ stock: 0 });

    expect(screen.getByText("Out of stock")).toBeTruthy();
    expect(screen.queryByText("Available")).toBeNull();
  });

  it("a cashier with process_sales but not manage_products marks an item sold out and back, both audited", async () => {
    env.permissions = new Set(["process_sales"]);
    const { unmount } = renderCard({ track_stock: false });

    fireEvent.click(screen.getByRole("button", { name: "Mark sold out: chicken pizza" }));
    await waitFor(() =>
      expect(db.exec("SELECT is_available, _synced FROM products")[0].values).toEqual([[0, 0]]),
    );
    unmount();

    renderCard({ track_stock: false, is_available: false });
    fireEvent.click(screen.getByRole("button", { name: "Mark available: chicken pizza" }));
    await waitFor(() => expect(db.exec("SELECT is_available FROM products")[0].values).toEqual([[1]]));

    expect(
      db.exec("SELECT action, table_name, record_id FROM audit_logs ORDER BY created_at, rowid")[0].values,
    ).toEqual([
      ["MARK_UNAVAILABLE", "products", "pizza"],
      ["MARK_AVAILABLE", "products", "pizza"],
    ]);
  });

  it("the barcode picker names availability instead of a count for untracked and unavailable items", () => {
    render(
      <BarcodeDisambiguationDialog
        open
        onOpenChange={() => {}}
        barcode="111"
        onSelectProduct={() => {}}
        products={[
          item({ id: "a", name: "margherita", track_stock: false }),
          item({ id: "b", name: "pepperoni", stock: 6, is_available: false }),
          item({ id: "c", name: "cola", stock: 4 }),
        ]}
      />,
    );

    expect(screen.getByText("Available")).toBeTruthy();
    expect(screen.getByText("Sold out")).toBeTruthy();
    expect(screen.getByText("4 in stock")).toBeTruthy();
    expect(screen.queryByText("0 in stock")).toBeNull();
    expect(screen.queryByText("6 in stock")).toBeNull();
  });

  it("a tracked item that is available has no sold-out toggle, so a stock gap is fixed in stock, not hidden", () => {
    env.permissions = new Set(["process_sales"]);
    renderCard({ stock: 4 });

    expect(screen.queryByRole("button", { name: /mark (sold out|available|unavailable)/i })).toBeNull();
  });

  it("a tracked item already marked unavailable can still be marked available again", () => {
    env.permissions = new Set(["process_sales"]);
    renderCard({ stock: 4, is_available: false });

    expect(screen.getByRole("button", { name: "Mark available: chicken pizza" })).toBeTruthy();
  });

  it("a user without process_sales does not see the toggle", () => {
    env.permissions = new Set(["manage_products"]);
    renderCard({ track_stock: false });

    expect(screen.queryByRole("button", { name: /mark (sold out|available|unavailable)/i })).toBeNull();
  });
});
