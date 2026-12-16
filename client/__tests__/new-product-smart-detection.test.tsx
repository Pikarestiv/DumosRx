import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, createEvent, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import initSqlJs, { type Database } from "sql.js";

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

vi.mock("@/lib/api/client", () => ({
  apiClient: { lookupNafdacByBarcode: vi.fn(() => Promise.resolve({ match: null })), linkNafdacBarcode: vi.fn() },
}));
vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/context/store-context", async () => {
  const { terminology } = await import("@/lib/context/store-terminology");
  return {
    useStore: () => ({
      storeType: "pharmacy",
      t: (key: string) => terminology("pharmacy")[key] || key,
      storeProfile: { currency: "NGN", uppercase_display_enabled: 0, store_type: "pharmacy", online_store_enabled: 0 },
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
vi.mock("@/components/pos/camera-scanner-dialog", () => ({ CameraScannerDialog: () => null }));

import { AddProductDialog } from "@/components/products/add-product-dialog";
import { apiClient } from "@/lib/api/client";
import { BARCODE_LOOKUP_ENDPOINTS } from "@/lib/constants/barcode-lookup";
import { STORAGE_KEYS } from "@/lib/storage-keys";

const OWN_BARCODE = "4006381333931";
const UNKNOWN_BARCODE = "96385074";
const REGISTRY_BARCODE = "036000291452";

describe("New product smart detection", () => {
  let db: Database;
  const originalFetch = globalThis.fetch;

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
    localStorage.clear();
    globalThis.fetch = vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))) as unknown as typeof fetch;
    db.run("DELETE FROM nafdac_catalog; DELETE FROM products;");
    db.run(`
      INSERT INTO nafdac_catalog (
        greenbook_product_id, product_name, normalized_name, registration_number,
        normalized_nrn, category, active_ingredients, strength, dosage_form,
        manufacturer_name, status, catalog_version
      ) VALUES
      (201, 'Ampiclox Powder', 'ampiclox powder', 'A10-0907', 'A100907', 'Drugs', 'Ampicillin + Cloxacillin', '500 mg', 'Powder', 'Bio-Pharmachemie', 'Active', 1)
    `);
    db.run(
      `INSERT INTO products (id, store_id, name, nafdac_number, barcode, selling_price, _deleted)
       VALUES ('own-1', 'store-1', 'Emzor Paracetamol', 'A4-5555', ?, 100, 0)`,
      [OWN_BARCODE],
    );
  });

  afterEach(() => {
    cleanup();
    globalThis.fetch = originalFetch;
  });

  function renderDialog(onAddProduct = vi.fn()) {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
        <AddProductDialog open onOpenChange={vi.fn()} onAddProduct={onAddProduct} />
      </QueryClientProvider>,
    );
    return { onAddProduct, nameInput: screen.getByRole("combobox", { name: /^name/i }) as HTMLInputElement };
  }

  const field = (id: string) => document.getElementById(id) as HTMLInputElement;

  let scanClock = 0;
  function scanKey(input: HTMLInputElement, key: string) {
    const event = createEvent.keyDown(input, { key });
    Object.defineProperty(event, "timeStamp", { value: (scanClock += 5) });
    return fireEvent(input, event);
  }

  function scanInto(input: HTMLInputElement, code: string) {
    scanClock += 1000;
    for (const ch of code) {
      scanKey(input, ch);
      fireEvent.change(input, { target: { value: input.value + ch } });
    }
    return scanKey(input, "Enter");
  }

  async function registryLookupsSettled() {
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalledTimes(BARCODE_LOOKUP_ENDPOINTS.length));
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
  }

  it("keeps the Name list closed on focus until something is typed", async () => {
    const { nameInput } = renderDialog();
    fireEvent.focus(nameInput);
    await waitFor(() => expect(nameInput.getAttribute("aria-expanded")).toBe("false"));
    expect(screen.queryByRole("listbox")).toBeNull();

    fireEvent.change(nameInput, { target: { value: "Ampi" } });
    expect(await screen.findByRole("option", { name: /Ampiclox Powder/i })).toBeTruthy();
  });

  it("fills only empty fields from an NRN picked in Name, summarises at the Name field and undoes exactly", async () => {
    const { nameInput } = renderDialog();
    fireEvent.click(screen.getByRole("button", { name: /more details/i }));
    fireEvent.change(field("strength"), { target: { value: "250mg" } });
    fireEvent.click(screen.getByRole("button", { name: /more details/i }));

    fireEvent.change(nameInput, { target: { value: "A10-09" } });
    const option = await screen.findByRole("option", { name: /Ampiclox Powder/i });
    expect(option.querySelector("mark")?.textContent).toBe("A10-09");
    fireEvent.mouseDown(option, { button: 0 });

    expect(
      await screen.findByText("Filled from NAFDAC Greenbook: A10-0907 · Powder · Bio-Pharmachemie ·"),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: /more details/i }).textContent).toMatch(/4 filled · Online: shown/);
    expect(nameInput.value).toBe("Ampiclox Powder");
    expect(field("strength").value).toBe("250mg");
    expect(field("genericName").value).toBe("Ampicillin + Cloxacillin");
    expect(field("nafdacNumber").value).toBe("A10-0907");

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(nameInput.value).toBe("A10-09");
    expect(field("strength").value).toBe("250mg");
    expect(field("genericName").value).toBe("");
    expect(field("nafdacNumber").value).toBe("");
    expect(screen.queryByText(/Filled from/)).toBeNull();
  });

  it("does not copy an In Catalog pick into a new product and offers to open it instead", async () => {
    const { nameInput } = renderDialog();
    fireEvent.change(nameInput, { target: { value: "A4-55" } });
    fireEvent.mouseDown(await screen.findByRole("option", { name: /Emzor Paracetamol/i }), { button: 0 });

    expect(await screen.findByText(/Already in your catalog/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open product" }).getAttribute("href")).toBe(
      "/inventory/catalog?productId=own-1",
    );
    expect(nameInput.value).toBe("A4-55");
    expect(field("nafdacNumber").value).toBe("");
  });

  it("points at the owning product when a barcode already in the catalog is typed in Name", async () => {
    const { nameInput } = renderDialog();
    fireEvent.change(nameInput, { target: { value: OWN_BARCODE } });
    expect(await screen.findByText(/This barcode belongs to/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open product" })).toBeTruthy();
  });

  it("moves a pasted unknown barcode out of Name into the Barcode field and keeps focus on Name", async () => {
    const { nameInput } = renderDialog();
    nameInput.focus();
    fireEvent.paste(nameInput, { clipboardData: { getData: () => UNKNOWN_BARCODE } });
    fireEvent.change(nameInput, { target: { value: UNKNOWN_BARCODE } });

    await waitFor(() => expect(field("barcode").value).toBe(UNKNOWN_BARCODE));
    expect(nameInput.value).toBe("");
    expect(document.activeElement).toBe(nameInput);
    expect(screen.getByText(new RegExp(`No match for barcode ${UNKNOWN_BARCODE}`))).toBeTruthy();
  });

  it("offers a registry hit for a barcode typed in Name and fills name and barcode on pick", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ status: 1, product: { product_name_en: "Coca-Cola 35cl", brands: "Coca-Cola" } }),
    }) as unknown as typeof fetch;
    const { nameInput } = renderDialog();
    fireEvent.change(nameInput, { target: { value: REGISTRY_BARCODE } });

    fireEvent.mouseDown(await screen.findByRole("option", { name: /Coca-Cola 35cl/i }), { button: 0 });
    expect(nameInput.value).toBe("Coca-Cola 35cl");
    expect(field("barcode").value).toBe(REGISTRY_BARCODE);
    expect(field("manufacturer").value).toBe("Coca-Cola");
    expect(screen.getByText(new RegExp(`^Filled from barcode ${REGISTRY_BARCODE}`))).toBeTruthy();
  });

  it("never submits or picks the highlighted row when a scanner bursts digits and Enter into Name", async () => {
    const { nameInput, onAddProduct } = renderDialog();
    fireEvent.change(nameInput, { target: { value: "Ampi" } });
    await screen.findByRole("option", { name: /Ampiclox Powder/i });
    fireEvent.keyDown(nameInput, { key: "ArrowDown" });
    fireEvent.change(nameInput, { target: { value: "" } });

    const notPrevented = scanInto(nameInput, UNKNOWN_BARCODE);

    expect(notPrevented).toBe(false);
    await waitFor(() => expect(field("barcode").value).toBe(UNKNOWN_BARCODE));
    expect(nameInput.value).toBe("");
    expect(onAddProduct).not.toHaveBeenCalled();
  });

  it("swallows a plain Enter in an ordinary field so it cannot submit the modal", () => {
    renderDialog();
    fireEvent.click(screen.getByRole("button", { name: /more details/i }));
    expect(fireEvent.keyDown(field("location"), { key: "Enter" })).toBe(false);
    expect(fireEvent.keyDown(screen.getByRole("button", { name: /more details/i }), { key: "Enter" })).toBe(true);
  });

  it("says the lookup could not run when offline and still offers a retry", async () => {
    const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    renderDialog();
    fireEvent.click(screen.getByRole("button", { name: /more details/i }));
    fireEvent.change(field("barcode"), { target: { value: UNKNOWN_BARCODE } });
    expect(await screen.findByText("Couldn’t look up — you can still save")).toBeTruthy();
    expect(screen.getByRole("button", { name: /look up again/i })).toBeTruthy();
    onLine.mockRestore();
  });

  it("leaves half-typed digits in Name after a typing pause and moves them only once Enter commits", async () => {
    const { nameInput } = renderDialog();
    nameInput.focus();
    fireEvent.change(nameInput, { target: { value: UNKNOWN_BARCODE } });
    await registryLookupsSettled();

    expect(nameInput.value).toBe(UNKNOWN_BARCODE);
    expect(field("barcode").value).toBe("");

    fireEvent.keyDown(nameInput, { key: "Enter" });
    expect(field("barcode").value).toBe(UNKNOWN_BARCODE);
    expect(nameInput.value).toBe("");
    expect(document.activeElement).toBe(nameInput);
  });

  it("reports a lookup that throws as failed with a retry instead of looking up forever", async () => {
    localStorage.setItem(STORAGE_KEYS.authToken, "token");
    vi.mocked(apiClient.lookupNafdacByBarcode).mockImplementationOnce(() => {
      throw new Error("boom");
    });
    renderDialog();
    fireEvent.click(screen.getByRole("button", { name: /more details/i }));
    fireEvent.change(field("barcode"), { target: { value: UNKNOWN_BARCODE } });

    expect(await screen.findByText("Couldn’t look up — you can still save")).toBeTruthy();
    expect(screen.getByRole("button", { name: /look up again/i })).toBeTruthy();
  });

  it("keeps the scan result under Name when the same scanned barcode is committed in the Barcode field", async () => {
    renderDialog();
    fireEvent.click(screen.getByRole("button", { name: /more details/i }));
    scanInto(field("location"), UNKNOWN_BARCODE);
    await waitFor(() => expect(screen.getAllByText("No match found — you can still save")).toHaveLength(2));

    fireEvent.blur(field("barcode"));
    expect(screen.getAllByText("No match found — you can still save")).toHaveLength(2);
  });

  it("restores a field outside the old strip list to its pre-scan value after a scan lands in it", () => {
    renderDialog();
    fireEvent.change(field("category"), { target: { value: "Syrups" } });
    scanInto(field("category"), UNKNOWN_BARCODE);

    expect(field("category").value).toBe("Syrups");
    expect(field("barcode").value).toBe(UNKNOWN_BARCODE);
  });

  it("says why a second scan was not used when the Barcode field already holds another code", () => {
    renderDialog();
    fireEvent.click(screen.getByRole("button", { name: /more details/i }));
    fireEvent.change(field("barcode"), { target: { value: OWN_BARCODE } });
    fireEvent.change(field("location"), { target: { value: "Shelf 2" } });
    scanInto(field("location"), UNKNOWN_BARCODE);

    expect(field("location").value).toBe("Shelf 2");
    expect(field("barcode").value).toBe(OWN_BARCODE);
    expect(screen.getByText(new RegExp(`Scanned barcode ${UNKNOWN_BARCODE} was not used`))).toBeTruthy();
  });
});
