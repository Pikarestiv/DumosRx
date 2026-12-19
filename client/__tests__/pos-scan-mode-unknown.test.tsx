import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import initSqlJs, { type Database } from "sql.js";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));
vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() }),
}));
vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({ vatPercentage: 0, t: (key: string) => key, storeProfile: { name: "Pikalocal Store" } }),
}));
vi.mock("@/lib/hooks/use-feature-gate", () => ({
  useFeatureGate: () => ({ canUseLoyaltyProgram: false, canSellWithoutStock: false }),
}));
vi.mock("@/lib/hooks/use-stock-visibility", () => ({
  useStockVisibility: () => ({ canSeeQuantities: true }),
}));
vi.mock("@/lib/hooks/use-permissions", () => ({ useHasPermission: () => true }));
vi.mock("@/components/scanner/barcode-camera", () => import("./helpers/barcode-camera-stand-in"));

import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { clearPOSCartStorage, type Product } from "@/lib/hooks/use-pos-cart";
import { ScanModeHarness, scan, statusText } from "./helpers/scan-mode-harness";

const products: Product[] = [
  { id: "p1", name: "Emzor Paracetamol", generic_name: "", strength: "", unit_price: 350, stock: 5, barcode: "111" },
  { id: "p2", name: "Panadol Extra", generic_name: "", strength: "", unit_price: 500, stock: 0, barcode: "111" },
  { id: "p3", name: "Peak Milk", generic_name: "", strength: "", unit_price: 2600, stock: 4 },
  { id: "p4", name: "Vitamin C", generic_name: "", strength: "", unit_price: 1500, stock: 10, barcode: "222" },
];

const UNKNOWN = "6154000123457";

function stubDesktop(matches: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

const decoding = () => screen.getByLabelText("camera feed").getAttribute("data-decoding");
const sheet = (name: RegExp) => screen.getByRole("dialog", { name });

describe("POS scan mode: unknown codes and several matches", () => {
  let db: Database;
  const barcodeOf = (id: string) => db.exec(`SELECT barcode FROM products WHERE id = '${id}'`)[0].values[0][0];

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
    clearPOSCartStorage();
    stubDesktop(false);
    db.run("DELETE FROM products; DELETE FROM _sync_queue;");
    for (const p of products) {
      db.run("INSERT INTO products (id, name, selling_price, barcode) VALUES (?, ?, ?, ?)", [
        p.id,
        p.name.toLowerCase(),
        p.unit_price,
        p.barcode ?? null,
      ]);
    }
  });
  afterEach(() => vi.unstubAllGlobals());

  it("on a phone, stops decoding and offers the unknown-barcode sheet; Skip resumes scanning", () => {
    render(<ScanModeHarness products={products} />);
    scan(UNKNOWN);

    const panel = sheet(/barcode not in your products/i);
    expect(panel.textContent).toContain(UNKNOWN);
    expect(screen.getByTestId("scan-frame").getAttribute("data-flash")).toBe("error");
    expect(decoding()).toBe("paused");

    fireEvent.click(within(panel).getByRole("button", { name: "Skip and keep scanning" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(decoding()).toBe("on");
    expect(screen.getByText("0 items")).toBeTruthy();
  });

  it("links the code to a picked product through the offline product edit, adds it and scans it next time", async () => {
    render(<ScanModeHarness products={products} />);
    scan(UNKNOWN);
    fireEvent.click(screen.getByRole("button", { name: /link to existing product/i }));
    fireEvent.change(screen.getByLabelText("Search products to link"), { target: { value: "peak" } });
    fireEvent.click(within(sheet(/link barcode/i)).getByRole("button", { name: /peak milk/i }));

    await waitFor(() => expect(screen.getByText("1 item")).toBeTruthy());
    expect(barcodeOf("p3")).toBe(UNKNOWN);
    expect(db.exec("SELECT COUNT(*) FROM _sync_queue WHERE table_name = 'products' AND record_id = 'p3'")[0].values[0][0]).toBe(1);
    expect(statusText()).toContain("added peak milk");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(decoding()).toBe("on");
  });

  it("asks before replacing a product's existing barcode", async () => {
    render(<ScanModeHarness products={products} />);
    scan(UNKNOWN);
    fireEvent.click(screen.getByRole("button", { name: /link to existing product/i }));
    fireEvent.click(within(sheet(/link barcode/i)).getByRole("button", { name: /vitamin c/i }));

    expect(screen.getByText(/replace the barcode on vitamin c/i)).toBeTruthy();
    expect(barcodeOf("p4")).toBe("222");
    fireEvent.click(screen.getByRole("button", { name: "Replace and add" }));
    await waitFor(() => expect(barcodeOf("p4")).toBe(UNKNOWN));
  });

  it("refuses a code another product already has and leaves the cart alone", async () => {
    db.run("INSERT INTO products (id, name, selling_price, barcode) VALUES ('hidden', 'old stock', 10, ?)", [UNKNOWN]);
    render(<ScanModeHarness products={products} />);
    scan(UNKNOWN);
    fireEvent.click(screen.getByRole("button", { name: /link to existing product/i }));
    fireEvent.click(within(sheet(/link barcode/i)).getByRole("button", { name: /peak milk/i }));

    expect((await screen.findByRole("alert")).textContent).toContain("old stock");
    expect(barcodeOf("p3")).toBeNull();
    expect(screen.getByText("0 items")).toBeTruthy();
  });

  it("without product permission offers only Search and Skip", () => {
    const onSearchProducts = vi.fn();
    render(<ScanModeHarness products={products} canManageProducts={false} onSearchProducts={onSearchProducts} />);
    scan(UNKNOWN);
    const panel = sheet(/barcode not in your products/i);
    expect(within(panel).queryByRole("button", { name: /link/i })).toBeNull();
    expect(within(panel).queryByRole("button", { name: /new product/i })).toBeNull();
    fireEvent.click(within(panel).getByRole("button", { name: "Search" }));
    expect(onSearchProducts).toHaveBeenCalledTimes(1);
  });

  it("hands New product the scanned code to prefill", () => {
    const onNewProduct = vi.fn();
    render(<ScanModeHarness products={products} onNewProduct={onNewProduct} />);
    scan(UNKNOWN);
    fireEvent.click(screen.getByRole("button", { name: /new product/i }));
    expect(onNewProduct).toHaveBeenCalledWith(UNKNOWN);
  });

  it("on desktop, keeps scanning and offers Link from the toast and the scan log", () => {
    stubDesktop(true);
    render(<ScanModeHarness products={products} />);
    scan(UNKNOWN);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(decoding()).toBe("on");

    const logLink = within(screen.getByRole("region", { name: "Scan log" })).getByRole("button", { name: "Link" });
    expect(within(screen.getByRole("status")).getByRole("button", { name: "Link" })).toBeTruthy();
    fireEvent.click(logLink);
    expect(sheet(/link barcode/i).textContent).toContain(UNKNOWN);
  });

  it("asks which product when several share a code, and applies the stock rules to the pick", () => {
    render(<ScanModeHarness products={products} />);
    scan("111");
    const picker = sheet(/choose a product/i);
    expect(decoding()).toBe("paused");

    fireEvent.click(within(picker).getByRole("button", { name: /panadol extra/i }));
    expect(statusText()).toContain("out of stock");
    expect(screen.getByText("0 items")).toBeTruthy();

    const barcodeBox = within(screen.getByRole("form", { name: "Barcode" })).getByLabelText("Barcode");
    fireEvent.change(barcodeBox, { target: { value: "111" } });
    fireEvent.submit(barcodeBox);
    fireEvent.click(within(sheet(/choose a product/i)).getByRole("button", { name: /emzor/i }));
    expect(screen.getByText("1 item")).toBeTruthy();
    expect(statusText()).toContain("added emzor paracetamol");
  });
});
