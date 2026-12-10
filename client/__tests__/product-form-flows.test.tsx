import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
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

describe("product form add-ons, shortcuts and quick picks", () => {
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
    env.maxOnlineProducts = null;
    localStorage.clear();
    db.run("DELETE FROM product_addons; DELETE FROM products; DELETE FROM categories;");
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
    fireEvent.click(await screen.findByRole("button", { name: /more details/i }));
    return onAddProduct;
  }

  const addonKind = () => screen.queryByRole("radio", { name: /^add-on/i }) as HTMLInputElement | null;
  const primary = (name: string) => screen.getByRole("button", { name });

  it("shows the kind picker for a non-restaurant item that is already an add-on", async () => {
    env.storeType = "pharmacy";
    await open(pizza({ isAddon: true }));

    expect(addonKind()?.checked).toBe(true);
  });

  it("choosing Add-on hides the Add-ons section, explains itself, relabels the button and submits is_addon = 1", async () => {
    const onAddProduct = await open();

    fireEvent.change(screen.getByLabelText(/^name/i), { target: { value: "Extra Cheese" } });
    fireEvent.change(screen.getByRole("spinbutton", { name: /selling price/i }), { target: { value: "500" } });
    fireEvent.click(addonKind() as HTMLElement);

    expect(screen.queryByRole("heading", { name: /^add-ons$/i })).toBeNull();
    expect(screen.queryByRole("combobox", { name: /link an add-on/i })).toBeNull();
    expect(
      screen.getByText(
        "This won't show on the main menu. After saving, link it to dishes from each dish's Add-ons list. Add-ons can't have add-ons of their own.",
      ),
    ).toBeTruthy();
    expect(screen.getByText("Default price. Each dish can set its own.")).toBeTruthy();
    expect(screen.getByRole("heading", { name: /^basics$/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /more details/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /save & add another/i })).toBeTruthy();

    const madeToOrder = screen.getByRole("radio", { name: /^(made fresh|made to order|not counted)$/i }) as HTMLInputElement;
    expect(madeToOrder.checked).toBe(true);
    fireEvent.change(screen.getByRole("spinbutton", { name: /estimated cost per item/i }), { target: { value: "200" } });
    expect(screen.getByRole("status", { name: /profit per sale/i }).textContent).toContain("₦300 · 60%");
    fireEvent.click(screen.getByRole("radio", { name: /^(packaged or bottled|ready-made|counted in stock)$/i }));
    expect(screen.getByRole("spinbutton", { name: /warn me when stock falls to/i })).toBeTruthy();
    expect(screen.getByLabelText(/^sold and counted in$/i)).toBeTruthy();
    fireEvent.click(madeToOrder);

    fireEvent.click(primary("Add add-on"));

    await waitFor(() => expect(onAddProduct).toHaveBeenCalled());
    const payload = onAddProduct.mock.calls[0][0];
    expect(payload.is_addon).toBe(1);
    expect(payload.id).toBeTruthy();
  });

  it("edits an existing restaurant add-on as an add-on without an Add-ons section", async () => {
    const onAddProduct = await open(pizza({ id: "a9", name: "extra cheese", sellingPrice: 500, isAddon: true, trackStock: false }));

    expect(screen.getByRole("heading", { name: "Edit add-on" })).toBeTruthy();
    expect(addonKind()?.checked).toBe(true);
    expect(screen.queryByRole("heading", { name: /^add-ons$/i })).toBeNull();
    expect(screen.getByText("Default price. Each dish can set its own.")).toBeTruthy();
    expect(screen.getByRole("radio", { name: /^(made fresh|made to order|not counted)$/i })).toBeTruthy();

    fireEvent.click(primary("Update add-on"));

    await waitFor(() => expect(onAddProduct).toHaveBeenCalled());
    expect(onAddProduct.mock.calls[0][0]).toMatchObject({ id: "a9", is_addon: 1, track_stock: 0, addons: [] });
  });

  it("links add-ons with a price on this dish and sort order, pre-generating UUID on create", async () => {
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
    fireEvent.change(screen.getByLabelText(/^name/i), { target: { value: "Loaded Pizza" } });
    fireEvent.change(screen.getByRole("spinbutton", { name: /selling price/i }), { target: { value: "5000" } });

    const picker = await screen.findByRole("combobox", { name: /link an add-on/i });
    await waitFor(() => expect(picker.hasAttribute("disabled")).toBe(false));
    fireEvent.click(picker);
    expect(screen.queryByRole("option", { name: /margherita/i })).toBeNull();
    fireEvent.click(await screen.findByRole("option", { name: /extra cheese/i }));

    fireEvent.click(picker);
    fireEvent.click(await screen.findByRole("option", { name: /grilled chicken/i }));

    const cheesePrice = screen.getByLabelText(/price of extra cheese on this dish/i) as HTMLInputElement;
    expect(cheesePrice.placeholder).toBe("500");
    fireEvent.change(cheesePrice, { target: { value: "400" } });
    fireEvent.click(screen.getByRole("button", { name: /move grilled chicken up/i }));

    expect(addonKind()?.disabled).toBe(true);
    expect(screen.getByText(/remove linked add-ons before marking this item as an add-on/i)).toBeTruthy();

    fireEvent.click(primary("Add menu item"));

    await waitFor(() => expect(onAddProduct).toHaveBeenCalled());
    const payload = onAddProduct.mock.calls[0][0];
    expect(payload.id).toMatch(/^[0-9a-f-]{36}$/i);
    expect(payload.is_addon).toBeNull();
    expect(payload.addons).toEqual([
      { addon_product_id: "a2", price_override: null, sort_order: 0 },
      { addon_product_id: "a1", price_override: 400, sort_order: 1 },
    ]);
  });

  it("Create a new add-on saves an add-on product without leaving the form and links it to the dish", async () => {
    const onAddProduct = await open();
    fireEvent.change(screen.getByLabelText(/^name/i), { target: { value: "Loaded Pizza" } });

    fireEvent.click(screen.getByRole("button", { name: /create a new add-on/i }));
    expect((screen.getByRole("button", { name: /create & link/i }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/new add-on name/i), { target: { value: "Extra Olives" } });
    fireEvent.change(screen.getByLabelText(/default price/i), { target: { value: "300" } });
    fireEvent.keyDown(screen.getByLabelText(/default price/i), { key: "Enter" });

    const olivesPrice = (await screen.findByLabelText(/price of extra olives on this dish/i)) as HTMLInputElement;
    expect(olivesPrice.placeholder).toBe("300");
    expect(screen.queryByLabelText(/new add-on name/i)).toBeNull();
    expect(onAddProduct).not.toHaveBeenCalled();
    const saved = db.exec(
      "SELECT id, is_addon, selling_price, track_stock FROM products WHERE lower(name) = 'extra olives' AND _deleted = 0",
    )[0]?.values;
    expect(saved).toHaveLength(1);
    expect(saved?.[0].slice(1)).toEqual([1, 300, 0]);
    expect((screen.getByLabelText(/^name/i) as HTMLInputElement).value).toBe("Loaded Pizza");

    fireEvent.change(screen.getByRole("spinbutton", { name: /selling price/i }), { target: { value: "5000" } });
    fireEvent.click(primary("Add menu item"));
    await waitFor(() => expect(onAddProduct).toHaveBeenCalled());
    expect(onAddProduct.mock.calls[0][0].addons).toEqual([
      { addon_product_id: saved?.[0][0], price_override: null, sort_order: 0 },
    ]);
  });

  it("loads existing add-ons on edit and unlocks the Add-on choice once they are removed", async () => {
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

    const overrideInput = (await screen.findByLabelText(/price of extra cheese on this dish/i)) as HTMLInputElement;
    expect(overrideInput.value).toBe("350");
    expect(addonKind()?.disabled).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: /remove extra cheese/i }));
    expect(addonKind()?.disabled).toBe(false);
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

    expect(((await screen.findByLabelText(/price of extra cheese on this dish/i)) as HTMLInputElement).value).toBe("350");

    fireEvent.change(screen.getByLabelText(/price of extra cheese on this dish/i), { target: { value: "999" } });
    fireEvent.click(screen.getByRole("button", { name: /remove extra cheese/i }));
    expect(screen.queryByLabelText(/price of extra cheese on this dish/i)).toBeNull();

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

    expect(((await screen.findByLabelText(/price of extra cheese on this dish/i)) as HTMLInputElement).value).toBe("350");
  });
  it.each([
    ["Cmd+Enter adds and closes", { metaKey: true }, false],
    ["Ctrl+Enter adds and closes", { ctrlKey: true }, false],
    ["Shift+Cmd+Enter adds and starts another", { metaKey: true, shiftKey: true }, true],
  ])("%s", async (_label, modifiers, keepOpen) => {
    const onAddProduct = await open(pizza());

    fireEvent.keyDown(screen.getByLabelText(/^name/i), { key: "Enter", ...modifiers });

    await waitFor(() => expect(onAddProduct).toHaveBeenCalledTimes(1));
    expect(onAddProduct.mock.calls[0][1]).toBe(keepOpen);
  });

  it("picks a menu section from the quick-pick chips", async () => {
    db.run("INSERT INTO categories (id, name, store_id, is_active, _deleted) VALUES ('c1', 'Mains', 'store-1', 1, 0)");
    db.run("INSERT INTO categories (id, name, store_id, is_active, _deleted) VALUES ('c2', 'Drinks', 'store-1', 1, 0)");
    renderDialog();

    const drinks = await screen.findByRole("button", { name: "Drinks" });
    fireEvent.click(drinks);

    expect((document.getElementById("category") as HTMLInputElement).value).toBe("Drinks");
    expect(drinks.getAttribute("aria-pressed")).toBe("true");
  });
});
