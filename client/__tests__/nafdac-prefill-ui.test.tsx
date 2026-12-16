import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, cleanup, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import initSqlJs, { type Database } from "sql.js";
import type { Product } from "@/components/products/types";
import { STORAGE_KEYS } from "@/lib/storage-keys";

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

const { lookupNafdacByBarcodeMock, linkNafdacBarcodeMock } = vi.hoisted(() => ({
  lookupNafdacByBarcodeMock: vi.fn(),
  linkNafdacBarcodeMock: vi.fn(),
}));
vi.mock("@/lib/api/client", () => ({
  apiClient: {
    lookupNafdacByBarcode: lookupNafdacByBarcodeMock,
    linkNafdacBarcode: linkNafdacBarcodeMock,
  },
}));
vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/db/queries/products", () => ({
  getProductList: () => Promise.resolve([]),
  getSupplierNames: () => Promise.resolve([]),
}));
vi.mock("@/lib/db/queries/categories", () => ({
  getCategoryList: () => Promise.resolve([]),
}));
vi.mock("@/lib/context/store-context", async () => {
  const { terminology } = await import("@/lib/context/store-terminology");
  return {
    useStore: () => ({
      storeType: "pharmacy",
      t: (key: string) => terminology("pharmacy")[key] || key,
      storeProfile: {
        currency: "NGN",
        uppercase_display_enabled: 0,
        store_type: "pharmacy",
        online_store_enabled: 0,
      },
    }),
  };
});
vi.mock("@/lib/hooks/use-feature-gate", () => ({
  useFeatureGate: () => ({
    canUseEcommerce: false,
    storefrontEntitlements: { storefront_enabled: false, max_online_products: null },
    getUpgradeMessage: () => "",
    withRestriction: (fn: unknown) => fn,
  }),
}));
vi.mock("@/components/pos/camera-scanner-dialog", () => ({
  CameraScannerDialog: () => null,
}));

import { AddProductDialog } from "@/components/products/add-product-dialog";

describe("dual-field NAFDAC Greenbook prefill & soft validation badge", () => {
  let db: Database;

  beforeAll(async () => {
    window.HTMLElement.prototype.hasPointerCapture ??= () => false;
    window.HTMLElement.prototype.scrollIntoView ??= () => {};
    const core = await import("@/lib/db/core");
    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const SQL = await initSqlJs({
      locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm"),
    });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    const { runSchemaMigrations, makeSqlJsAdapter } = await import(
      "@/lib/db/schema-migrations"
    );
    await runSchemaMigrations(makeSqlJsAdapter(db));
    core.__setDatabaseForTesting(db);
    core.setActiveStoreId("store-1");
  });

  beforeEach(() => {
    cleanup();
    localStorage.clear();
    lookupNafdacByBarcodeMock.mockReset().mockResolvedValue({ match: null });
    linkNafdacBarcodeMock.mockReset().mockResolvedValue({ linked: true });
    db.run("DELETE FROM nafdac_catalog; DELETE FROM products;");
    db.run(`
      INSERT INTO nafdac_catalog (
        greenbook_product_id, product_name, normalized_name, registration_number,
        normalized_nrn, category, active_ingredients, strength, dosage_form,
        manufacturer_name, status, catalog_version
      ) VALUES
      (101, 'Zinnat Tablet', 'zinnat tablet', '04-9123', '049123', 'Drugs', 'Cefuroxime', '500 mg', 'Tablet', 'GSK Nigeria', 'Active', 1),
      (102, 'DuoPack Syrup', 'duopack syrup', 'B4-7788', 'B47788', 'Drugs', 'Amoxicillin', '125 mg/5ml', 'Suspension', 'Maker One', 'Active', 1),
      (103, 'DuoPack Drops', 'duopack drops', 'B4-7788', 'B47788', 'Drugs', 'Amoxicillin', '100 mg/ml', 'Drops', 'Maker One', 'Expired', 1)
    `);
  });

  function renderDialog(
    onAddProduct = vi.fn(),
    editingProduct?: Product,
    onOpenChange = vi.fn(),
  ) {
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}
      >
        <AddProductDialog
          open
          onOpenChange={onOpenChange}
          onAddProduct={onAddProduct}
          editingProduct={editingProduct}
        />
      </QueryClientProvider>,
    );
    return { onAddProduct, onOpenChange };
  }

  it("matches hyphen-free NRN in Product Name field, prefills details, and clears NRN when Name is cleared", async () => {
    renderDialog();
    const nameInput = screen.getByRole("combobox", { name: /^name/i });
    fireEvent.focus(nameInput);
    fireEvent.change(nameInput, { target: { value: "049123" } });

    const option = await screen.findByRole("option", { name: /Zinnat Tablet/i });
    fireEvent.mouseDown(option, { button: 0 });

    fireEvent.click(await screen.findByRole("button", { name: /more details/i }));
    expect(((await screen.findByLabelText(/nafdac/i)) as HTMLInputElement).value).toBe("04-9123");
    expect((document.getElementById("strength") as HTMLInputElement).value).toBe("500 mg");

    fireEvent.click(within(nameInput.parentElement as HTMLElement).getByRole("button", { name: /^clear$/i }));
    expect((screen.getByLabelText(/nafdac/i) as HTMLInputElement).value).toBe("");
    expect((document.getElementById("strength") as HTMLInputElement).value).toBe("");
  });

  it("shows NAFDAC field matches in the floating list as you type, picks with the keyboard, closes on Escape without closing the modal, and saves unknown NRNs", async () => {
    const onOpenChange = vi.fn();
    const { onAddProduct } = renderDialog(vi.fn(), undefined, onOpenChange);
    fireEvent.change(screen.getByRole("combobox", { name: /^name/i }), {
      target: { value: "Custom Brand Name" },
    });
    fireEvent.change(screen.getByRole("spinbutton", { name: /selling price/i }), {
      target: { value: "2500" },
    });

    fireEvent.click(await screen.findByRole("button", { name: /more details/i }));
    const nrnInput = await screen.findByLabelText(/nafdac/i);

    fireEvent.change(nrnInput, { target: { value: "04-91" } });
    const prefixOption = await screen.findByRole("option", { name: /Zinnat Tablet/i });
    expect(within(prefixOption).getByText("04-91", { selector: "mark" })).toBeTruthy();
    expect(screen.queryByText(/Active in NAFDAC Greenbook/i)).toBeNull();
    expect(screen.queryByRole("button", { name: /choose match/i })).toBeNull();

    fireEvent.change(nrnInput, { target: { value: "b47788" } });
    expect(await screen.findByText(/Active in NAFDAC Greenbook/i)).toBeTruthy();
    expect(await screen.findByRole("option", { name: /DuoPack Drops/i })).toBeTruthy();
    expect(nrnInput.getAttribute("aria-expanded")).toBe("true");

    fireEvent.keyDown(nrnInput, { key: "Escape" });
    expect(nrnInput.getAttribute("aria-expanded")).toBe("false");
    expect(onOpenChange).not.toHaveBeenCalledWith(false);

    fireEvent.keyDown(nrnInput, { key: "ArrowDown" });
    await screen.findByRole("option", { name: /DuoPack Syrup/i });
    fireEvent.keyDown(nrnInput, { key: "ArrowDown" });
    fireEvent.keyDown(nrnInput, { key: "Enter" });

    expect((screen.getByRole("combobox", { name: /^name/i }) as HTMLInputElement).value).toBe(
      "Custom Brand Name",
    );
    expect((screen.getByLabelText(/nafdac/i) as HTMLInputElement).value).toBe("B4-7788");
    expect((document.getElementById("strength") as HTMLInputElement).value).toBe("125 mg/5ml");

    fireEvent.change(nrnInput, { target: { value: "Z9-9999" } });
    expect(await screen.findByText(/Not found in Greenbook snapshot/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /add product/i }));
    const continueBtn = await screen.findByRole("button", { name: /continue anyway/i });
    fireEvent.click(continueBtn);
    await waitFor(() => expect(onAddProduct).toHaveBeenCalled());
  });

  it("links barcode with disambiguated greenbookProductId only when authenticated and not impersonated", async () => {
    const onAddProduct = vi.fn((_p, _keepOpen, resetForm) => resetForm?.());
    renderDialog(onAddProduct);

    let saveCalls = 0;
    const fillAndSave = async () => {
      const nameInput = await screen.findByRole("combobox", { name: /^name/i });
      fireEvent.focus(nameInput);
      fireEvent.change(nameInput, { target: { value: "049123" } });
      fireEvent.mouseDown(await screen.findByRole("option", { name: /Zinnat Tablet/i }), {
        button: 0,
      });
      fireEvent.change(screen.getByRole("spinbutton", { name: /selling price/i }), {
        target: { value: "3500" },
      });
      const detailsBtn = await screen.findByRole("button", { name: /more details/i });
      if (detailsBtn.getAttribute("aria-expanded") !== "true") {
        fireEvent.click(detailsBtn);
      }
      fireEvent.change(document.getElementById("barcode") as HTMLInputElement, {
        target: { value: "6159876543210" },
      });
      fireEvent.click(screen.getByRole("button", { name: /add product/i }));
      fireEvent.click(await screen.findByRole("button", { name: /continue anyway/i }));
      saveCalls += 1;
      await waitFor(() => expect(onAddProduct).toHaveBeenCalledTimes(saveCalls));
      await waitFor(() => expect(screen.queryByRole("dialog", { name: /missing details/i })).toBeNull());
    };

    await fillAndSave();
    expect(linkNafdacBarcodeMock).not.toHaveBeenCalled();

    localStorage.setItem(STORAGE_KEYS.authToken, "valid-token");
    localStorage.setItem(STORAGE_KEYS.impersonatedUser, JSON.stringify({ id: "u1" }));
    await fillAndSave();
    expect(linkNafdacBarcodeMock).not.toHaveBeenCalled();

    localStorage.removeItem(STORAGE_KEYS.impersonatedUser);
    await fillAndSave();
    await waitFor(() =>
      expect(linkNafdacBarcodeMock).toHaveBeenCalledWith({
        barcode: "6159876543210",
        nafdacNumber: "04-9123",
        greenbookProductId: 101,
        productName: "Zinnat Tablet",
      }),
    );
  });
});
