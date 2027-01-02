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

  const trackStock = () => screen.queryByRole("radio", { name: /^(packaged or bottled|ready-made|counted in stock)$/i }) as HTMLInputElement | null;
  const madeToOrder = () => screen.queryByRole("radio", { name: /^(made fresh|made to order|not counted)$/i }) as HTMLInputElement | null;
  const menuItemKind = () => screen.queryByRole("radio", { name: /^menu item/i }) as HTMLInputElement | null;
  const addonKind = () => screen.queryByRole("radio", { name: /^add-on/i }) as HTMLInputElement | null;
  const costInput = () => screen.queryByRole("spinbutton", { name: /estimated cost per item/i });
  const reorderInput = () => screen.queryByRole("spinbutton", { name: /warn me when stock falls to/i });
  const sizeGroup = () => screen.queryByLabelText(/^a size of which/i);
  const manufacturer = () => screen.queryByLabelText(/^manufacturer$/i);
  const regNo = () => screen.queryByRole("combobox", { name: /reg\. no|registration|nafdac/i });
  const profitTile = () => screen.queryByRole("status", { name: /profit per sale/i });
  const section = (heading: RegExp) => screen.getByRole("heading", { name: heading }).closest("section") as HTMLElement;
  const primary = (name: string) => screen.getByRole("button", { name });

  it("a restaurant asks what is being added, then shows Basics, Stock defaulting to Made to order, and Add-ons", async () => {
    renderDialog();

    expect(await screen.findByRole("heading", { name: "New menu item" })).toBeTruthy();
    expect(screen.getByText("Only the name is required. You can fill in the rest later.")).toBeTruthy();
    expect(menuItemKind()?.checked).toBe(true);
    expect(addonKind()?.checked).toBe(false);
    expect(section(/^basics$/i).contains(screen.getByLabelText(/^name/i))).toBe(true);
    expect(section(/^stock$/i).contains(madeToOrder())).toBe(true);
    expect(madeToOrder()?.checked).toBe(true);
    expect(costInput()).toBeTruthy();
    expect(screen.getByText(/don't also log these ingredients under expenses/i)).toBeTruthy();
    expect(reorderInput()).toBeNull();
    expect(screen.getByRole("heading", { name: /^add-ons$/i })).toBeTruthy();
    expect(screen.getByRole("combobox", { name: /link an add-on/i })).toBeTruthy();
    expect(screen.queryByRole("switch", { name: /counted in stock|packaged or bottled|ready-made|serve as add-on/i })).toBeNull();
  });

  it("an add-on in a restaurant is not counted or counted in stock, not made fresh or packaged", async () => {
    renderDialog();
    fireEvent.click(await screen.findByRole("radio", { name: /^add-on/i }));

    expect(screen.getByRole("radio", { name: /^not counted$/i })).toBeTruthy();
    expect(screen.getByRole("radio", { name: /^counted in stock$/i })).toBeTruthy();
    expect(screen.queryByRole("radio", { name: /^made fresh$/i })).toBeNull();
    expect(screen.queryByRole("radio", { name: /^packaged or bottled$/i })).toBeNull();
  });

  it("shows profit per sale only once a cost is entered, including a zero cost and a loss", async () => {
    renderDialog();
    fireEvent.change(await screen.findByRole("spinbutton", { name: /selling price/i }), { target: { value: "2500" } });

    expect(profitTile()).toBeNull();

    fireEvent.change(costInput() as HTMLElement, { target: { value: "1100" } });
    expect(profitTile()?.textContent).toContain("₦1,400 · 56%");

    fireEvent.change(costInput() as HTMLElement, { target: { value: "0" } });
    expect(profitTile()?.textContent).toContain("₦2,500 · 100%");

    fireEvent.change(costInput() as HTMLElement, { target: { value: "3000" } });
    expect(profitTile()?.textContent).toContain("−₦500 · -20%");

    fireEvent.change(costInput() as HTMLElement, { target: { value: "" } });
    expect(profitTile()).toBeNull();
  });

  it("Track stock shows the unit fields and reorder level labelled with the units typed", async () => {
    await open(pizza({ baseUnit: "Bottle", bulkUnit: "Crate", unitsPerBulk: 12, reorderLevel: 10, trackStock: true }));

    expect(trackStock()?.checked).toBe(true);
    expect(screen.getByLabelText(/^sold and counted in$/i)).toBeTruthy();
    expect(screen.getByLabelText(/^bought in/i)).toBeTruthy();
    expect((screen.getByRole("spinbutton", { name: "Bottles per crate" }) as HTMLInputElement).value).toBe("12");
    expect((reorderInput() as HTMLInputElement).value).toBe("10");
    expect(screen.getAllByText("bottles")).toHaveLength(2);
    expect((screen.getByRole("spinbutton", { name: /maximum stock/i }) as HTMLInputElement).value).toBe("");
    expect(costInput()).toBeNull();
  });

  it("labels the pack size Units per bulk while the bulk and base units are blank", async () => {
    await open(pizza({ baseUnit: "", bulkUnit: "", trackStock: true }));

    expect(screen.getByRole("spinbutton", { name: "Units per bulk" })).toBeTruthy();
  });

  it("a restaurant hides Manufacturer and Reg. No and switches between Made to order and Track stock", async () => {
    await open();

    expect(manufacturer()).toBeNull();
    expect(regNo()).toBeNull();
    expect(reorderInput()).toBeNull();

    fireEvent.click(trackStock() as HTMLElement);
    expect(reorderInput()).toBeTruthy();
    expect(costInput()).toBeNull();

    fireEvent.click(madeToOrder() as HTMLElement);
    expect(costInput()).toBeTruthy();
  });

  it("keeps a restaurant's hidden manufacturer and registration number on save", async () => {
    const onAddProduct = await open(pizza({ manufacturer: "Acme Foods", nafdacNumber: "04-1234" }));

    fireEvent.click(primary("Update menu item"));

    await waitFor(() => expect(onAddProduct).toHaveBeenCalled());
    expect(onAddProduct.mock.calls[0][0]).toMatchObject({ manufacturer: "Acme Foods", nafdac_number: "04-1234" });
  });

  it("keeps hidden unit and reorder values in the payload while an item is made to order", async () => {
    const onAddProduct = await open(
      pizza({ trackStock: false, baseUnit: "Plate", bulkUnit: "Tray", unitsPerBulk: 6, reorderLevel: 4 }),
    );

    fireEvent.click(primary("Update menu item"));

    await waitFor(() => expect(onAddProduct).toHaveBeenCalled());
    expect(onAddProduct.mock.calls[0][0]).toMatchObject({
      track_stock: 0, base_unit: "Plate", bulk_unit: "Tray", units_per_bulk: 6, reorder_level: 4,
    });
  });

  it("a restaurant shows Size and the size group under More details", async () => {
    await open();

    const more = section(/more details/i);
    expect(more.contains(screen.getByLabelText(/^size$/i))).toBe(true);
    expect(more.contains(sizeGroup())).toBe(true);
  });

  it("a restaurant calls the product a menu item and the category a menu section", async () => {
    await open();

    expect(primary("Add menu item")).toBeTruthy();
    expect(screen.getByText("Menu section")).toBeTruthy();
    expect(screen.getByRole("button", { name: /save & add another/i })).toBeTruthy();
  });

  it("a pharmacy always tracks stock, has no kind picker or add-ons, and keeps its fields in More details", async () => {
    env.storeType = "pharmacy";
    await open();

    expect(screen.getByRole("heading", { name: "New product" })).toBeTruthy();
    expect(madeToOrder()).toBeNull();
    expect(trackStock()).toBeNull();
    expect(menuItemKind()).toBeNull();
    expect(addonKind()).toBeNull();
    expect(screen.queryByRole("heading", { name: /^add-ons$/i })).toBeNull();
    expect(costInput()).toBeNull();
    expect(reorderInput()).toBeTruthy();
    expect(sizeGroup()).toBeNull();
    const more = section(/more details/i);
    for (const label of [/^strength \/ size$/i, /^manufacturer$/i, /^generic name$/i, /^dosage form$/i, /^requires prescription/i, /^controlled substance$/i]) {
      expect(more.contains(screen.getByLabelText(label))).toBe(true);
    }
    expect(more.contains(regNo())).toBe(true);
    expect(primary("Add product")).toBeTruthy();
  });

  it("a pharmacy can switch a legacy untracked product back to tracked but not back to made to order", async () => {
    env.storeType = "pharmacy";
    await open(pizza({ trackStock: false }));

    expect(madeToOrder()?.checked).toBe(true);
    fireEvent.click(trackStock() as HTMLElement);
    expect(madeToOrder()).toBeNull();
    expect(reorderInput()).toBeTruthy();
  });

  it("a fashion store defaults to Track stock, allows Made to order, and has no kind picker", async () => {
    env.storeType = "fashion";
    await open();

    expect(sizeGroup()).toBeTruthy();
    expect(menuItemKind()).toBeNull();
    expect(trackStock()?.checked).toBe(true);
    expect(costInput()).toBeNull();

    fireEvent.click(madeToOrder() as HTMLElement);
    expect(madeToOrder()?.checked).toBe(true);
    expect(costInput()).toBeTruthy();
    expect(reorderInput()).toBeNull();
  });

  it("distinguishes blank (null), explicit zero, and positive Estimated cost on save", async () => {
    const onAddProduct = await open(pizza({ trackStock: false }));

    fireEvent.click(primary("Update menu item"));
    await waitFor(() => expect(onAddProduct).toHaveBeenCalledTimes(1));
    expect(onAddProduct.mock.calls[0][0].default_cost_price).toBeNull();

    fireEvent.change(costInput() as HTMLElement, { target: { value: "0" } });
    fireEvent.click(primary("Update menu item"));
    await waitFor(() => expect(onAddProduct).toHaveBeenCalledTimes(2));
    expect(onAddProduct.mock.calls[1][0].default_cost_price).toBe(0);

    fireEvent.change(costInput() as HTMLElement, { target: { value: "2800" } });
    fireEvent.click(primary("Update menu item"));
    await waitFor(() => expect(onAddProduct).toHaveBeenCalledTimes(3));
    expect(onAddProduct.mock.calls[2][0].default_cost_price).toBe(2800);
  });

  it("disables Made to order while the product has stock on hand", async () => {
    await open(pizza({ stockQuantity: 5 }));

    expect(madeToOrder()?.disabled).toBe(true);
    expect(screen.getByText(/sell or adjust the remaining stock to zero first/i)).toBeTruthy();
  });

  it("saves a made-to-order item with its size group and is_addon left NULL", async () => {
    const onAddProduct = await open(pizza());

    fireEvent.click(madeToOrder() as HTMLElement);
    fireEvent.change(sizeGroup() as HTMLElement, { target: { value: "Margherita" } });
    fireEvent.click(primary("Update menu item"));

    await waitFor(() => expect(onAddProduct).toHaveBeenCalled());
    const payload = onAddProduct.mock.calls[0][0];
    expect(payload).toMatchObject({ id: "p1", track_stock: 0, variant_group: "Margherita", is_addon: null });
  });

  it("saves a tracked item with track_stock left NULL", async () => {
    const onAddProduct = await open(pizza({ trackStock: false }));

    fireEvent.click(trackStock() as HTMLElement);
    fireEvent.click(primary("Update menu item"));

    await waitFor(() => expect(onAddProduct).toHaveBeenCalled());
    expect(onAddProduct.mock.calls[0][0]).toMatchObject({ track_stock: null });
  });

  it("allows listing a sibling item in an already-listed size group at the Starter/Pro cap", async () => {
    env.maxOnlineProducts = 1;
    db.run(
      "INSERT INTO products (id, name, selling_price, show_online, variant_group, is_addon, is_active, store_id, _deleted) VALUES ('p-small', 'margherita small', 3500, 1, 'margherita', 0, 1, 'store-1', 0)",
    );

    const onAddProduct = await open();
    fireEvent.change(screen.getByLabelText(/^name/i), { target: { value: "Margherita Large" } });
    fireEvent.change(screen.getByRole("spinbutton", { name: /selling price/i }), { target: { value: "5500" } });
    fireEvent.change(sizeGroup() as HTMLElement, { target: { value: "Margherita" } });

    const showOnlineSwitch = screen.getByRole("switch", { name: /show on online store/i });
    await waitFor(() => {
      fireEvent.click(showOnlineSwitch);
      expect(showOnlineSwitch.getAttribute("aria-checked")).toBe("true");
    });

    fireEvent.click(primary("Add menu item"));
    await waitFor(() => expect(onAddProduct).toHaveBeenCalled());
    expect(onAddProduct.mock.calls[0][0]).toMatchObject({ show_online: 1, variant_group: "Margherita" });
  });
});
