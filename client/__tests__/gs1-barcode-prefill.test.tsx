import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import initSqlJs, { type Database } from "sql.js";
import React from "react";
import { parseGs1Barcode } from "@/lib/utils/gs1-parser";
import { applyLotOrGs1Input } from "@/components/procurement/apply-gs1-lot-input";
import { findAuditItemByScanCode } from "@/components/stock-batch/use-audit-scan-jump";
import type { AuditItem } from "@/components/stock-batch/stock-audits";

const toastInfo = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { info: toastInfo, success: vi.fn(), error: vi.fn(), warning: vi.fn() }),
}));

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));

vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({
    t: (k: string) => (k === "product" ? "Product" : k === "category" ? "Category" : k),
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

describe("GS1 DataMatrix parser & optional barcode metadata prefill", () => {
  let db: Database;
  let core: typeof import("@/lib/db/core");
  let AddProductDialog: typeof import("@/components/products/add-product-dialog").AddProductDialog;
  const originalFetch = globalThis.fetch;

  beforeAll(async () => {
    core = await import("@/lib/db/core");
    const dialogMod = await import("@/components/products/add-product-dialog");
    AddProductDialog = dialogMod.AddProductDialog;

    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const { runSchemaMigrations, makeSqlJsAdapter } = await import("@/lib/db/schema-migrations");
    const SQL = await initSqlJs({
      locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm"),
    });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    await runSchemaMigrations(makeSqlJsAdapter(db));
    core.__setDatabaseForTesting(db);
    core.setActiveStoreId("store-a");
  });

  beforeEach(() => {
    toastInfo.mockClear();
    db.run("DELETE FROM products;");
    db.run("DELETE FROM categories;");
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("parses parenthesized and raw FNC1 GS1 DataMatrix strings including DD=00 end-of-month expiry", () => {
    const human = parseGs1Barcode("(01)09501101530003(17)270630(10)LOT99A(21)SN42");
    expect(human).toEqual({
      gtin: "09501101530003",
      ean13: "9501101530003",
      expiryDate: "2027-06-30",
      batchNumber: "LOT99A",
      serialNumber: "SN42",
    });

    const rawFebNonLeap = parseGs1Barcode(
      "]d201095011015300031727020010BATCH77\x1d21SER001",
    );
    expect(rawFebNonLeap).toEqual({
      gtin: "09501101530003",
      ean13: "9501101530003",
      expiryDate: "2027-02-28",
      batchNumber: "BATCH77",
      serialNumber: "SER001",
    });

    const rawFebLeap = parseGs1Barcode("(01)09501101530003(17)280200(10)LEAP1");
    expect(rawFebLeap?.expiryDate).toBe("2028-02-29");
  });

  it("returns null for plain EAN-13, GTIN-14, product names, and standard lot strings", () => {
    expect(parseGs1Barcode("5012345678900")).toBeNull();
    expect(parseGs1Barcode("09501101530003")).toBeNull();
    expect(parseGs1Barcode("Paracetamol (500mg)")).toBeNull();
    expect(parseGs1Barcode("BATCH-2026-A")).toBeNull();
  });

  it("keeps the GTIN and expiry but drops a lot or serial it cannot delimit, never truncating or guessing it", () => {
    const gtinOnly = { gtin: "09501101530003", ean13: "9501101530003" };
    expect(parseGs1Barcode("010950110153000310LOT12317271231")).toEqual(gtinOnly);
    expect(parseGs1Barcode("010950110153000310LOT1231727123121SER")).toEqual(gtinOnly);
    expect(parseGs1Barcode("010950110153000321SER0011727123110LOT1")).toEqual(gtinOnly);
    expect(parseGs1Barcode("010950110153000310ABCDEFGHIJKLMNOPQRSTUVWXYZ")).toEqual(gtinOnly);
    expect(parseGs1Barcode("010950110153000310ABCDEFGHIJKLMNOPQRSTUVWXYZ\x1d17271231")).toEqual({
      ...gtinOnly,
      expiryDate: "2027-12-31",
    });

    expect(parseGs1Barcode("010950110153000317261231" + "10ABC\x1d21123411170630999")).toEqual({
      ...gtinOnly,
      expiryDate: "2026-12-31",
      batchNumber: "ABC",
    });
    expect(parseGs1Barcode("010950110153000317261231" + "102411170630")).toEqual({
      ...gtinOnly,
      expiryDate: "2026-12-31",
    });

    const items: AuditItem[] = [
      { id: "prod-1", name: "Amoxil 500mg", sku: "SKU-1", category: "Antibiotics", barcode: "9501101530003", systemQty: 1 },
    ];
    expect(findAuditItemByScanCode(items, "010950110153000317261231102411170630")?.id).toBe("prod-1");

    expect(parseGs1Barcode("010950110153000310LOT123\x1d17271231\x1d21SER")).toEqual({
      gtin: "09501101530003",
      ean13: "9501101530003",
      batchNumber: "LOT123",
      expiryDate: "2027-12-31",
      serialNumber: "SER",
    });
    expect(parseGs1Barcode("01095011015300031727123110LOT123")?.batchNumber).toBe("LOT123");
  });

  it("matches 13-digit catalog barcode when a GS1 DataMatrix pack is scanned in Cycle Count", () => {
    const items: AuditItem[] = [
      {
        id: "prod-1",
        name: "Amoxil 500mg",
        sku: "SKU-1",
        category: "Antibiotics",
        barcode: "9501101530003",
        systemQty: 20,
        countedQty: undefined,
        costPrice: 1200,
        sellingPrice: 1800,
      },
    ];

    const matched = findAuditItemByScanCode(
      items,
      "]d201095011015300031727103110LOT88",
    );
    expect(matched?.id).toBe("prod-1");
  });

  it("auto-populates both batch number and expiry date when GS1 code is scanned into PO receiving", () => {
    const changes: Record<string, string | number> = {};
    applyLotOrGs1Input(
      "poi-1",
      "(01)09501101530003(17)271130(10)PHARMA-LOT-9",
      (_id, field, value) => {
        changes[field] = value;
      },
    );
    expect(changes).toEqual({
      lot_number: "PHARMA-LOT-9",
      expiry_date: "2027-11-30",
    });

    const plainChanges: Record<string, string | number> = {};
    applyLotOrGs1Input("poi-1", "MANUAL-LOT-5", (_id, field, value) => {
      plainChanges[field] = value;
    });
    expect(plainChanges).toEqual({
      lot_number: "MANUAL-LOT-5",
    });
  });

  it.each([
    ["parenthesised", "(01)05000101054321(17)280531(10)B44"],
    ["raw FNC1", "01050001010543211728053110B44"],
  ])("keeps the GTIN when a keyboard-wedge scanner types a %s GS1 code one character at a time", async (_form, code) => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <AddProductDialog open={true} onOpenChange={vi.fn()} onAddProduct={vi.fn()} />
      </QueryClientProvider>,
    );

    const barcodeInput = (await screen.findByLabelText(/^Barcode$/i)) as HTMLInputElement;
    for (const ch of code) {
      fireEvent.change(barcodeInput, { target: { value: barcodeInput.value + ch } });
    }
    fireEvent.keyDown(barcodeInput, { key: "Enter" });

    expect(barcodeInput.value).toBe("5000101054321");
    expect(toastInfo).toHaveBeenCalledTimes(1);
    expect(toastInfo).toHaveBeenCalledWith("GS1 barcode parsed (Lot B44, Exp 2028-05-31)");

    fireEvent.blur(barcodeInput);
    expect(barcodeInput.value).toBe("5000101054321");
    expect(toastInfo).toHaveBeenCalledTimes(1);
  });

  it("falls back to manual entry without blocking the form when the registry lookup fails", async () => {
    globalThis.fetch = vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))) as unknown as typeof fetch;
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
        <AddProductDialog open={true} onOpenChange={vi.fn()} onAddProduct={vi.fn()} />
      </QueryClientProvider>,
    );

    const barcodeInput = (await screen.findByLabelText(/^Barcode$/i)) as HTMLInputElement;
    fireEvent.change(barcodeInput, { target: { value: "5000101054321" } });
    fireEvent.click(screen.getByRole("button", { name: /Lookup product details from barcode/i }));

    const nameInput = document.getElementById("name") as HTMLInputElement;
    fireEvent.change(nameInput, { target: { value: "Typed while looking up" } });

    await waitFor(() =>
      expect(toastInfo).toHaveBeenCalledWith(
        "No catalog match found for this barcode. Enter product details manually.",
      ),
    );
    expect(nameInput.value).toBe("Typed while looking up");
    expect(barcodeInput.value).toBe("5000101054321");
  });

  it("prefills only empty fields from external barcode lookup without overwriting user-entered values", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({
          status: 1,
          product: {
            product_name_en: "Cussons Baby Mild Lotion",
            brands: "PZ Cussons, Cussons",
            quantity: "200ml",
            categories: "Baby Care, Skincare",
          },
        }),
    }) as unknown as typeof fetch;

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <AddProductDialog
          open={true}
          onOpenChange={vi.fn()}
          onAddProduct={vi.fn()}
          initialData={{ category: "Toiletries" }}
        />
      </QueryClientProvider>,
    );

    const barcodeInput = await screen.findByLabelText(/^Barcode$/i);
    fireEvent.change(barcodeInput, {
      target: { value: "(01)05000101054321(17)280531(10)B44" },
    });
    fireEvent.blur(barcodeInput);

    expect((barcodeInput as HTMLInputElement).value).toBe("5000101054321");

    const lookupBtn = screen.getByRole("button", {
      name: /Lookup product details from barcode/i,
    });
    fireEvent.click(lookupBtn);

    await waitFor(() => {
      const nameInput = document.getElementById("name") as HTMLInputElement;
      expect(nameInput.value).toBe("Cussons Baby Mild Lotion");
    });

    const manufacturerInput = document.getElementById("manufacturer") as HTMLInputElement;
    const strengthInput = document.getElementById("strength") as HTMLInputElement;
    const categoryInput = document.getElementById("category") as HTMLInputElement;

    expect(manufacturerInput.value).toBe("PZ Cussons");
    expect(strengthInput.value).toBe("200ml");
    expect(categoryInput.value).toBe("Toiletries");
    expect(screen.getByText("Filled from barcode 5000101054321")).toBeTruthy();

    fireEvent.change(document.getElementById("name") as HTMLInputElement, { target: { value: "Cussons Lotion 200ml" } });
    expect(screen.queryByText(/filled from barcode/i)).toBeNull();
  });
});
