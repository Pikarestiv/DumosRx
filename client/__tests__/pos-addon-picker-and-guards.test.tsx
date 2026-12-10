import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { act, render, screen, fireEvent, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import initSqlJs, { type Database } from "sql.js";
import type { ResolvedProductAddon } from "@/lib/db/queries/product-addons";
import type { Product } from "@/lib/hooks/use-pos-cart";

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

const errorToasts: string[] = [];
const warningToasts: string[] = [];
const successToasts: string[] = [];

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));
vi.mock("@/lib/hooks/use-stock-visibility", () => ({
  useStockVisibility: () => ({ canSeeQuantities: true }),
}));
vi.mock("@/lib/hooks/use-permissions", () => ({
  useHasPermission: () => true,
}));
vi.mock("@/lib/context/auth-context", () => ({
  useAuth: () => ({ user: { id: "cashier-1", name: "Cashier" } }),
}));
vi.mock("@/lib/hooks/use-feature-gate", () => ({
  useFeatureGate: () => ({
    canUseLoyaltyProgram: true,
    canSellWithoutStock: false,
    canUseResellerCommission: false,
    canUseMarkupSales: false,
    canUseProformaQuotes: false,
    withRestriction: (fn: unknown) => fn,
  }),
}));
vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({
    vatPercentage: 0,
    storeType: "restaurant",
    storeProfile: { currency: "NGN", store_type: "restaurant" },
    t: (k: string) => (k === "unavailable_toast" ? "{name} unavailable" : k),
  }),
}));
vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), {
    success: (m: string) => successToasts.push(m),
    error: (m: string) => errorToasts.push(m),
    warning: (m: string) => warningToasts.push(m),
    info: vi.fn(),
  }),
}));

import { usePOSCart, clearPOSCartStorage } from "@/lib/hooks/use-pos-cart";
import { usePOSAddToCart } from "@/lib/hooks/use-pos-add-to-cart";
import { usePOSScan } from "@/lib/hooks/use-pos-scan";
import { usePOSHeldTransactions } from "@/lib/hooks/use-pos-held-transactions";
import { PosAddonPickerDialog } from "@/components/pos/pos-addon-picker-dialog";
import { POSCart } from "@/components/pos/pos-cart";

function makeProduct(overrides: Partial<Product> = {}): Product {
  return {
    id: "pizza-1",
    name: "Chicken Pizza",
    generic_name: "",
    strength: "Medium",
    unit_price: 7000,
    cost_price: 3000,
    stock: 0,
    track_stock: false,
    is_available: true,
    is_addon: false,
    ...overrides,
  };
}

describe("POS add-on picker, standalone guards & held-cart recall", () => {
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
    localStorage.setItem("dumos_user", JSON.stringify({ id: "cashier-1" }));
  });

  beforeEach(() => {
    errorToasts.length = 0;
    warningToasts.length = 0;
    successToasts.length = 0;
    clearPOSCartStorage();
    db.run("DELETE FROM held_transactions; DELETE FROM sale_items; DELETE FROM sales; DELETE FROM products;");
  });

  it("blocks standalone is_addon products across addToCart, handleAddToCart, and barcode scan", () => {
    const addon = makeProduct({
      id: "addon-1",
      name: "Extra Cheese",
      unit_price: 500,
      barcode: "ADDON-001",
      is_addon: true,
      track_stock: true,
      stock: 0,
    });

    const { result } = renderHook(() => usePOSCart([addon]));

    act(() => result.current.addToCart(addon));
    expect(result.current.cart).toHaveLength(0);
    expect(errorToasts.length).toBeGreaterThan(0);

    errorToasts.length = 0;
    const { result: addHook } = renderHook(() =>
      usePOSAddToCart({
        cart: [],
        addToCart: result.current.addToCart,
        isPrescriptionLocked: false,
        canSellWithoutStock: false,
        setSearchTerm: vi.fn(),
        addonLinksByParent: {},
      }),
    );

    act(() => addHook.current.handleAddToCart(addon));
    expect(addHook.current.spotSourceProduct).toBeNull();
    expect(result.current.cart).toHaveLength(0);
    expect(errorToasts.length).toBeGreaterThan(0);

    const { result: scanHook } = renderHook(() =>
      usePOSScan({
        products: [addon],
        searchTerm: "",
        setSearchTerm: vi.fn(),
        addToCart: addHook.current.handleAddToCart,
      }),
    );

    successToasts.length = 0;
    act(() => scanHook.current.handleScanSuccess("ADDON-001"));
    expect(successToasts).toHaveLength(0);
    expect(result.current.cart).toHaveLength(0);
  });

  it("strips standalone or orphaned add-ons on held-cart recall and preserves intact parent-child fields", async () => {
    const pizza = makeProduct({ id: "p1", name: "Chicken Pizza", unit_price: 7500 });
    const cheese = makeProduct({ id: "a1", name: "Extra Cheese", unit_price: 600, is_addon: true });

    const heldPayload = [
      { ...pizza, id: "line-p1", product_id: "p1", parent_cart_line_id: null, quantity: 2, unit_price: 7000, original_unit_price: 7000, subtotal: 14000 },
      { ...cheese, id: "line-c1", product_id: "a1", parent_cart_line_id: "line-p1", per_unit_qty: 2, price_override: 450, quantity: 4, unit_price: 450, original_unit_price: 500, subtotal: 1800 },
      { ...cheese, id: "line-orphan", product_id: "a1", parent_cart_line_id: "missing-parent", per_unit_qty: 1, quantity: 1, unit_price: 500, original_unit_price: 500, subtotal: 500 },
      { ...cheese, id: "line-standalone", product_id: "a1", parent_cart_line_id: null, quantity: 1, unit_price: 500, original_unit_price: 500, subtotal: 500 },
    ];

    db.run(
      "INSERT INTO held_transactions (id, store_id, customer_name, items_json, total_amount) VALUES ('h1', 'store-1', 'Walk-in', ?, 16800)",
      [JSON.stringify(heldPayload)],
    );

    const restoreCart = vi.fn();
    const { result } = renderHook(
      () =>
        usePOSHeldTransactions({
          cart: [],
          total: 0,
          discount: 0,
          discountType: "fixed",
          selectedCustomer: null,
          clearCart: vi.fn(),
          setSelectedCustomer: vi.fn(),
          products: [pizza, cheese],
          services: [],
          restoreCart,
          customers: [],
          setShowHeldDialog: vi.fn(),
          isResellerSale: false,
          markupType: null,
        }),
      {
        wrapper: ({ children }) => (
          <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
            {children}
          </QueryClientProvider>
        ),
      },
    );

    await act(async () => {
      await result.current.handleRecallTransaction({
        id: "h1",
        customer_id: null,
        customer_name: "Walk-in",
        items_json: JSON.stringify(heldPayload),
        total_amount: 16800,
        discount: 0,
        discount_type: "fixed",
        is_reseller_sale: 0,
        markup_type: null,
        created_at: new Date().toISOString(),
      });
    });

    expect(restoreCart).toHaveBeenCalledTimes(1);
    const restored = restoreCart.mock.calls[0][0];
    expect(restored).toHaveLength(2);
    expect(restored[0]).toMatchObject({ id: "line-p1", product_id: "p1", unit_price: 7500, quantity: 2 });
    expect(restored[1]).toMatchObject({
      id: "line-c1",
      product_id: "a1",
      parent_cart_line_id: "line-p1",
      per_unit_qty: 2,
      price_override: 450,
      unit_price: 450,
      quantity: 4,
    });
  });

  it("blocks unlinked is_addon = 1 rows inside writeSaleTransaction", async () => {
    const { writeSaleTransaction, StandaloneAddonError } = await import("@/lib/hooks/pos-sale-writer");
    db.run("INSERT INTO products (id, name, selling_price, is_addon, store_id, _deleted) VALUES ('a1', 'Extra Cheese', 500, 1, 'store-1', 0)");

    await expect(
      writeSaleTransaction({
        cart: [
          {
            id: "line-bad",
            product_id: "a1",
            name: "Extra Cheese",
            generic_name: "",
            strength: "",
            unit_price: 500,
            original_unit_price: 500,
            cost_price: 100,
            stock: 0,
            quantity: 1,
            subtotal: 500,
            is_addon: true,
          },
        ],
        subtotal: 500,
        tax: 0,
        total: 500,
        discount: 0,
        rawDiscount: 0,
        discountType: "fixed",
        redeemedOption: null,
        selectedCustomer: null,
        canUseLoyaltyProgram: false,
        isResellerSale: false,
        markupType: null,
        resellerCommissionPercentage: 0,
        resellerMarkup: 0,
        resellerCommissionAmount: 0,
        paymentMethod: "cash",
        amountPaid: "500",
        paymentSplits: [],
        selectedAccountId: "",
        saleNote: "",
        isRefillDispense: false,
        cashierId: "cashier-1",
        transactionNumber: "DRX-GUARD-1",
        earnedPoints: 0,
        storeType: "restaurant",
      }),
    ).rejects.toThrow(StandaloneAddonError);

    expect(db.exec("SELECT COUNT(*) FROM sales")[0].values[0][0]).toBe(0);
  });

  it("opens PosAddonPickerDialog for items with add-ons, shows unavailable states, and renders children indented in POSCart", async () => {
    const pizza = makeProduct({ id: "p1", name: "Chicken Pizza", unit_price: 7000 });
    const cheese = makeProduct({ id: "a1", name: "Extra Cheese", unit_price: 500, is_addon: true });
    const drink = makeProduct({ id: "a2", name: "Malt Drink", unit_price: 900, is_addon: true, is_available: false });
    const links: ResolvedProductAddon[] = [
      {
        id: "pa1", store_id: "store-1", parent_product_id: "p1", addon_product_id: "a1",
        price_override: 400, sort_order: 0, addon_name: "Extra Cheese", addon_strength: null,
        addon_selling_price: 500, effective_price: 400, addon_track_stock: false,
        addon_is_available: true, addon_stock: 0,
      },
      {
        id: "pa2", store_id: "store-1", parent_product_id: "p1", addon_product_id: "a2",
        price_override: null, sort_order: 1, addon_name: "Malt Drink", addon_strength: null,
        addon_selling_price: 900, effective_price: 900, addon_track_stock: false,
        addon_is_available: false, addon_stock: 0,
      },
    ];

    const onConfirm = vi.fn();
    render(
      <PosAddonPickerDialog
        open
        onOpenChange={vi.fn()}
        product={pizza}
        addons={links}
        catalogProducts={[pizza, cheese, drink]}
        currencyCode="NGN"
        canSellWithoutStock={false}
        onConfirm={onConfirm}
      />,
    );

    expect(screen.getByText(/unavailable/i)).toBeTruthy();
    const increaseDrink = screen.getByRole("button", { name: /increase malt drink quantity/i }) as HTMLButtonElement;
    expect(increaseDrink.disabled).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: /increase chicken pizza quantity/i }));
    fireEvent.click(screen.getByRole("button", { name: /increase extra cheese quantity/i }));
    fireEvent.click(screen.getByRole("button", { name: /add to cart/i }));

    await waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(1));
    expect(onConfirm).toHaveBeenCalledWith(
      [{ product: cheese, per_unit_qty: 1, price_override: 400 }],
      2,
    );

    const { rerender } = render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <POSCart
          cart={[
            { ...pizza, id: "line-p1", product_id: "p1", parent_cart_line_id: null, quantity: 2, original_unit_price: 7000, subtotal: 14000 },
            { ...cheese, id: "line-c1", product_id: "a1", parent_cart_line_id: "line-p1", per_unit_qty: 1, price_override: 400, unit_price: 400, original_unit_price: 500, quantity: 2, subtotal: 800 },
          ]}
          subtotal={14800}
          tax={0}
          total={14800}
          discount={0}
          vatPercentage={0}
          updateQuantity={vi.fn()}
          removeFromCart={vi.fn()}
          onRequestClearCart={vi.fn()}
          onCheckout={vi.fn()}
        />
      </QueryClientProvider>,
    );
    expect(rerender).toBeTypeOf("function");
    const childRow = document.querySelector("[data-parent-cart-line-id='line-p1']");
    expect(childRow).toBeTruthy();
  });

  it("increments an already spot-sourced line on quick re-tap or scan and suppresses scan toast when rejected", () => {
    const outOfStock = makeProduct({
      id: "spot-1",
      name: "Bespoke Gown",
      unit_price: 25000,
      barcode: "BESPOKE-1",
      track_stock: true,
      stock: 0,
    });
    const unavailable = makeProduct({
      id: "unavail-1",
      name: "Unavailable Dish",
      unit_price: 4000,
      barcode: "UNAVAIL-1",
      track_stock: false,
      is_available: false,
    });

    const { result: cartHook } = renderHook(() => usePOSCart([outOfStock, unavailable]));
    act(() => {
      cartHook.current.addToCart(outOfStock, {
        isSpotSourced: true,
        sourcingCost: 15000,
        paymentSource: "cash_drawer",
        partner: "Partner",
      });
    });

    const { result: addHook } = renderHook(() =>
      usePOSAddToCart({
        cart: cartHook.current.cart,
        addToCart: cartHook.current.addToCart,
        isPrescriptionLocked: false,
        canSellWithoutStock: false,
        setSearchTerm: vi.fn(),
        addonLinksByParent: {},
      }),
    );

    let addedSpot = false;
    act(() => {
      addedSpot = addHook.current.handleAddToCart(outOfStock);
    });
    expect(addedSpot).toBe(true);
    expect(cartHook.current.cart.find((i) => i.product_id === "spot-1")?.quantity).toBe(2);

    const { result: scanHook } = renderHook(() =>
      usePOSScan({
        products: [outOfStock, unavailable],
        searchTerm: "",
        setSearchTerm: vi.fn(),
        addToCart: addHook.current.handleAddToCart,
      }),
    );

    successToasts.length = 0;
    act(() => scanHook.current.handleScanSuccess("UNAVAIL-1"));
    expect(successToasts).toHaveLength(0);
    expect(cartHook.current.cart.find((i) => i.product_id === "unavail-1")).toBeUndefined();
  });
});
