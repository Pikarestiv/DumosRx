import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import initSqlJs, { type Database } from "sql.js";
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

const env = vi.hoisted(() => ({ storeType: "restaurant", maxOnlineProducts: null as number | null }));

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
    storefrontEntitlements: { storefront_enabled: true, max_online_products: env.maxOnlineProducts },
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
    env.storeType = "restaurant";
    db.run("DELETE FROM product_addons; DELETE FROM products;");
  });

  function renderDialog(editingProduct?: Product, onAddProduct = vi.fn()) {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
        <AddProductDialog open onOpenChange={() => {}} onAddProduct={onAddProduct} editingProduct={editingProduct} />
      </QueryClientProvider>,
    );
    return onAddProduct;
  }

  async function open(editingProduct?: Product, onAddProduct = vi.fn()) {
    renderDialog(editingProduct, onAddProduct);
    fireEvent.click(await screen.findByRole("button", { name: /additional details/i }));
    return onAddProduct;
  }

  const trackStock = () => screen.queryByRole("switch", { name: /track stock/i });
  const sizeGroup = () => screen.queryByLabelText(/part of a size group/i);
  const manufacturer = () => screen.queryByLabelText(/^manufacturer$/i);
  const regNo = () => screen.queryByRole("textbox", { name: /reg\. no|registration|nafdac/i });
  const packagingHeading = () => screen.queryByRole("heading", { name: /packaging & units/i });
  const section = (heading: RegExp) => screen.getByRole("heading", { name: heading }).parentElement as HTMLElement;

  it("a restaurant puts Track stock in Basic Information and shows Add-ons without expanding Additional Details", async () => {
    renderDialog();

    const basicInfo = section(/basic information/i);
    expect(basicInfo.contains(await screen.findByRole("switch", { name: /track stock/i }))).toBe(true);
    expect(basicInfo.contains(screen.getByRole("spinbutton", { name: /estimated unit cost/i }))).toBe(true);
    expect(screen.getByRole("heading", { name: /^add-ons$/i })).toBeTruthy();
    expect(screen.getByRole("switch", { name: /serve as add-on/i })).toBeTruthy();
    expect(screen.getByText(/linked add-ons/i)).toBeTruthy();
  });

  it("a restaurant hides Manufacturer and Reg. No, and shows Packaging & Units only once Track stock is on", async () => {
    await open();

    expect(manufacturer()).toBeNull();
    expect(regNo()).toBeNull();
    expect(packagingHeading()).toBeNull();

    fireEvent.click(trackStock() as HTMLElement);
    expect(packagingHeading()).toBeTruthy();
    expect(screen.getByRole("spinbutton", { name: /reorder level/i })).toBeTruthy();
    expect(screen.queryByRole("spinbutton", { name: /estimated unit cost/i })).toBeNull();
  });

  it("keeps a restaurant's hidden manufacturer and registration number on save", async () => {
    const onAddProduct = await open(pizza({ manufacturer: "Acme Foods", nafdacNumber: "04-1234" }));

    fireEvent.click(screen.getByRole("button", { name: "Update Menu item" }));

    await waitFor(() => expect(onAddProduct).toHaveBeenCalled());
    expect(onAddProduct.mock.calls[0][0]).toMatchObject({ manufacturer: "Acme Foods", nafdac_number: "04-1234" });
  });

  it("a restaurant shows Size, Track stock (defaulting OFF), Estimated Unit Cost with double-counting warning, and the size group", async () => {
    await open();

    expect(screen.getByLabelText(/^size$/i)).toBeTruthy();
    expect(trackStock()?.getAttribute("aria-checked")).toBe("false");
    expect(screen.getByRole("spinbutton", { name: /estimated unit cost/i })).toBeTruthy();
    expect(screen.getByRole("img", { name: /double-count/i })).toBeTruthy();
    expect(screen.queryByRole("spinbutton", { name: /reorder level/i })).toBeNull();
    expect(sizeGroup()).toBeTruthy();
  });

  it("a restaurant calls the product a menu item and the category a menu section", async () => {
    await open();

    expect(screen.getByRole("button", { name: "Add Menu item" })).toBeTruthy();
    expect(screen.getByText("Menu section")).toBeTruthy();
    expect(screen.getByText("Menu item Name *")).toBeTruthy();
  });

  it("a pharmacy shows Strength / Size and enforces tracking without Track stock or size group", async () => {
    env.storeType = "pharmacy";
    await open();

    expect(screen.getByLabelText(/strength \/ size/i)).toBeTruthy();
    expect(trackStock()).toBeNull();
    expect(screen.queryByLabelText(/estimated unit cost/i)).toBeNull();
    expect(sizeGroup()).toBeNull();
    expect(manufacturer()).toBeTruthy();
    expect(regNo()).toBeTruthy();
    expect(packagingHeading()).toBeTruthy();
    expect(screen.getByRole("spinbutton", { name: /reorder level/i })).toBeTruthy();
  });

  it("a fashion store defaults tracking ON, allows turning it OFF with Estimated Unit Cost, and preserves existing products", async () => {
    env.storeType = "fashion";
    await open();

    expect(sizeGroup()).toBeTruthy();
    expect(trackStock()?.getAttribute("aria-checked")).toBe("true");
    expect(screen.queryByRole("spinbutton", { name: /estimated unit cost/i })).toBeNull();

    fireEvent.click(trackStock() as HTMLElement);
    expect(trackStock()?.getAttribute("aria-checked")).toBe("false");
    expect(screen.getByRole("spinbutton", { name: /estimated unit cost/i })).toBeTruthy();
    expect(screen.queryByRole("spinbutton", { name: /reorder level/i })).toBeNull();
  });

  it("shows Track stock in any store type while the product is untracked, so it can be turned back on", async () => {
    env.storeType = "general";
    await open(pizza({ trackStock: false }));

    expect(trackStock()?.getAttribute("aria-checked")).toBe("false");
    expect(screen.getByRole("spinbutton", { name: /estimated unit cost/i })).toBeTruthy();
  });

  it("distinguishes blank (null), explicit zero, and positive Estimated Unit Cost on save", async () => {
    const onAddProduct = await open(pizza({ trackStock: false }));

    fireEvent.click(screen.getByRole("button", { name: "Update Menu item" }));
    await waitFor(() => expect(onAddProduct).toHaveBeenCalledTimes(1));
    expect(onAddProduct.mock.calls[0][0].default_cost_price).toBeNull();

    const costInput = screen.getByRole("spinbutton", { name: /estimated unit cost/i });
    fireEvent.change(costInput, { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: "Update Menu item" }));
    await waitFor(() => expect(onAddProduct).toHaveBeenCalledTimes(2));
    expect(onAddProduct.mock.calls[1][0].default_cost_price).toBe(0);

    fireEvent.change(costInput, { target: { value: "2800" } });
    fireEvent.click(screen.getByRole("button", { name: "Update Menu item" }));
    await waitFor(() => expect(onAddProduct).toHaveBeenCalledTimes(3));
    expect(onAddProduct.mock.calls[2][0].default_cost_price).toBe(2800);
  });

  it("disables turning tracking off while the product has stock on hand", async () => {
    await open(pizza({ stockQuantity: 5 }));

    expect((trackStock() as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/sell or adjust the remaining stock to zero first/i)).toBeTruthy();
  });

  it("saves an untracked item with its size group and is_addon left NULL", async () => {
    const onAddProduct = await open(pizza());

    fireEvent.click(trackStock() as HTMLElement);
    fireEvent.change(sizeGroup() as HTMLElement, { target: { value: "Margherita" } });
    fireEvent.click(screen.getByRole("button", { name: "Update Menu item" }));

    await waitFor(() => expect(onAddProduct).toHaveBeenCalled());
    const payload = onAddProduct.mock.calls[0][0];
    expect(payload).toMatchObject({ id: "p1", track_stock: 0, variant_group: "Margherita", is_addon: null });
  });

  it("saves a tracked item with track_stock left NULL", async () => {
    const onAddProduct = await open(pizza({ trackStock: false }));

    fireEvent.click(trackStock() as HTMLElement);
    fireEvent.click(screen.getByRole("button", { name: "Update Menu item" }));

    await waitFor(() => expect(onAddProduct).toHaveBeenCalled());
    expect(onAddProduct.mock.calls[0][0]).toMatchObject({ track_stock: null });
  });

  it("shows Serve as add-on and Linked add-ons for restaurants and hides them for pharmacy unless editing an add-on", async () => {
    await open();
    expect(screen.getByRole("switch", { name: /serve as add-on/i })).toBeTruthy();
    expect(screen.getByText(/linked add-ons/i)).toBeTruthy();

    cleanup();
    env.storeType = "pharmacy";
    await open();
    expect(screen.queryByRole("switch", { name: /serve as add-on/i })).toBeNull();
    expect(screen.queryByText(/linked add-ons/i)).toBeNull();

    cleanup();
    await open(pizza({ isAddon: true }));
    expect(screen.getByRole("switch", { name: /serve as add-on/i }).getAttribute("aria-checked")).toBe("true");
  });

  it("hides linked add-ons when Serve as add-on is toggled on and submits is_addon = 1", async () => {
    const onAddProduct = await open();

    fireEvent.change(screen.getByLabelText(/menu item name/i), { target: { value: "Extra Cheese" } });
    fireEvent.change(screen.getByRole("spinbutton", { name: /selling price/i }), { target: { value: "500" } });

    const addonSwitch = screen.getByRole("switch", { name: /serve as add-on/i });
    fireEvent.click(addonSwitch);
    expect(screen.queryByText(/linked add-ons/i)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Add Menu item" }));

    await waitFor(() => expect(onAddProduct).toHaveBeenCalled());
    const payload = onAddProduct.mock.calls[0][0];
    expect(payload.is_addon).toBe(1);
    expect(payload.id).toBeTruthy();
  });

  it("links add-ons with price override and sort order, pre-generating UUID on create", async () => {
    db.run(
      "INSERT INTO products (id, name, selling_price, is_addon, is_active, store_id, _deleted) VALUES ('a1', 'extra cheese', 500, 1, 1, 'store-1', 0)",
    );
    db.run(
      "INSERT INTO products (id, name, selling_price, is_addon, is_active, store_id, _deleted) VALUES ('a2', 'grilled chicken', 1200, 1, 1, 'store-1', 0)",
    );
    db.run(
      "INSERT INTO products (id, name, selling_price, is_addon, is_active, store_id, _deleted) VALUES ('p-main', 'margherita', 4000, 0, 1, 'store-1', 0)",
    );

    const onAddProduct = await open();
    fireEvent.change(screen.getByLabelText(/menu item name/i), { target: { value: "Loaded Pizza" } });
    fireEvent.change(screen.getByRole("spinbutton", { name: /selling price/i }), { target: { value: "5000" } });

    const picker = await screen.findByLabelText(/add an add-on/i);
    fireEvent.click(picker);
    expect(screen.queryByRole("option", { name: /margherita/i })).toBeNull();
    fireEvent.click(await screen.findByRole("option", { name: /extra cheese/i }));

    fireEvent.click(picker);
    fireEvent.click(await screen.findByRole("option", { name: /grilled chicken/i }));

    fireEvent.change(screen.getByLabelText(/price override for extra cheese/i), {
      target: { value: "400" },
    });
    fireEvent.click(screen.getByRole("button", { name: /move grilled chicken up/i }));

    expect(screen.getByRole("switch", { name: /serve as add-on/i }).hasAttribute("disabled")).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Add Menu item" }));

    await waitFor(() => expect(onAddProduct).toHaveBeenCalled());
    const payload = onAddProduct.mock.calls[0][0];
    expect(payload.id).toMatch(/^[0-9a-f-]{36}$/i);
    expect(payload.is_addon).toBeNull();
    expect(payload.addons).toEqual([
      { addon_product_id: "a2", price_override: null, sort_order: 0 },
      { addon_product_id: "a1", price_override: 400, sort_order: 1 },
    ]);
  });

  it("loads existing add-ons on edit and unlocks Serve as add-on once they are removed", async () => {
    db.run(
      "INSERT INTO products (id, name, selling_price, is_addon, is_active, store_id, _deleted) VALUES ('p1', 'margherita', 4500, NULL, 1, 'store-1', 0)",
    );
    db.run(
      "INSERT INTO products (id, name, selling_price, is_addon, is_active, store_id, _deleted) VALUES ('a1', 'extra cheese', 500, 1, 1, 'store-1', 0)",
    );
    db.run(
      "INSERT INTO product_addons (id, store_id, parent_product_id, addon_product_id, price_override, sort_order, _deleted) VALUES ('pa-1', 'store-1', 'p1', 'a1', 350, 0, 0)",
    );

    await open(pizza({ id: "p1" }));

    const overrideInput = (await screen.findByLabelText(/price override for extra cheese/i)) as HTMLInputElement;
    expect(overrideInput.value).toBe("350");

    const addonSwitch = screen.getByRole("switch", { name: /serve as add-on/i });
    expect(addonSwitch.hasAttribute("disabled")).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: /remove extra cheese/i }));
    expect(addonSwitch.hasAttribute("disabled")).toBe(false);
  });

  it("resets unsaved add-on edits when dialog closes and reopens on the same product", async () => {
    db.run(
      "INSERT INTO products (id, name, selling_price, is_addon, is_active, store_id, _deleted) VALUES ('p1', 'margherita', 4500, NULL, 1, 'store-1', 0)",
    );
    db.run(
      "INSERT INTO products (id, name, selling_price, is_addon, is_active, store_id, _deleted) VALUES ('a1', 'extra cheese', 500, 1, 1, 'store-1', 0)",
    );
    db.run(
      "INSERT INTO product_addons (id, store_id, parent_product_id, addon_product_id, price_override, sort_order, _deleted) VALUES ('pa-1', 'store-1', 'p1', 'a1', 350, 0, 0)",
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    const product = pizza({ id: "p1" });
    const view = render(
      <QueryClientProvider client={qc}>
        <AddProductDialog open onOpenChange={() => {}} onAddProduct={vi.fn()} editingProduct={product} />
      </QueryClientProvider>,
    );

    fireEvent.click(await screen.findByRole("button", { name: /additional details/i }));
    expect(((await screen.findByLabelText(/price override for extra cheese/i)) as HTMLInputElement).value).toBe("350");

    fireEvent.change(screen.getByLabelText(/price override for extra cheese/i), { target: { value: "999" } });
    fireEvent.click(screen.getByRole("button", { name: /remove extra cheese/i }));
    expect(screen.queryByLabelText(/price override for extra cheese/i)).toBeNull();

    view.rerender(
      <QueryClientProvider client={qc}>
        <AddProductDialog open={false} onOpenChange={() => {}} onAddProduct={vi.fn()} editingProduct={product} />
      </QueryClientProvider>,
    );
    view.rerender(
      <QueryClientProvider client={qc}>
        <AddProductDialog open onOpenChange={() => {}} onAddProduct={vi.fn()} editingProduct={product} />
      </QueryClientProvider>,
    );

    fireEvent.click(await screen.findByRole("button", { name: /additional details/i }));
    expect(((await screen.findByLabelText(/price override for extra cheese/i)) as HTMLInputElement).value).toBe("350");
    env.maxOnlineProducts = null;
  });

  it("allows listing a sibling item in an already-listed size group at the Starter/Pro cap", async () => {
    env.maxOnlineProducts = 1;
    db.run(
      "INSERT INTO products (id, name, selling_price, show_online, variant_group, is_addon, is_active, store_id, _deleted) VALUES ('p-small', 'margherita small', 3500, 1, 'margherita', 0, 1, 'store-1', 0)",
    );

    const onAddProduct = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
        <AddProductDialog open onOpenChange={() => {}} onAddProduct={onAddProduct} />
      </QueryClientProvider>,
    );

    fireEvent.click(await screen.findByRole("button", { name: /additional details/i }));
    fireEvent.change(screen.getByLabelText(/menu item name/i), { target: { value: "Margherita Large" } });
    fireEvent.change(screen.getByRole("spinbutton", { name: /selling price/i }), { target: { value: "5500" } });
    fireEvent.change(sizeGroup() as HTMLElement, { target: { value: "Margherita" } });

    const showOnlineSwitch = screen.getByRole("switch", { name: /list on online store/i });
    await waitFor(() => {
      fireEvent.click(showOnlineSwitch);
      expect(showOnlineSwitch.getAttribute("aria-checked")).toBe("true");
    });

    fireEvent.click(screen.getByRole("button", { name: "Add Menu item" }));
    await waitFor(() => expect(onAddProduct).toHaveBeenCalled());
    expect(onAddProduct.mock.calls[0][0]).toMatchObject({ show_online: 1, variant_group: "Margherita" });
    env.maxOnlineProducts = null;
  });
});
