import { describe, it, expect, vi, beforeEach, afterEach, onTestFinished } from "vitest";
import { screen, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import ExcelJS from "exceljs";
import { BROWSER_BUILD_NOTE, CatalogExportButton, EXPORT_WARNING, LARGE_XLSX_NOTE } from "@/app/admin/products/export-dialog";
import { asRole, nav, renderUi, request, resetCatalogMocks, row, state } from "./helpers/admin-catalog";
import type { CatalogFilters } from "@/lib/types/admin-catalog";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("next/navigation", async () => (await import("./helpers/nav-mock")).navigationMock());

type Init = { method?: string; body?: Record<string, unknown>; signal?: AbortSignal };
const EXPORT_ID = "0b6f3f0e-6f5b-4a39-9a2f-3f1d6a7c9e11";
const columns = ["family_id", "variant_id", "brand", "store_count", "currency", "price_min", "price_avg", "price_max", "priced_stores", "stores"];
const exportRow = (over: Record<string, string | number | null> = {}) => ({
  family_id: "f1", variant_id: "v1", brand: "Panadol", store_count: 2, currency: "NGN", price_min: "100.00", price_avg: "150.50", price_max: "201.00", priced_stores: 2, stores: "Lagos; Abuja", ...over,
});

let pages: Array<unknown> = [];
let held: Array<() => void> = [];
let hold = false;
let blobs: Blob[] = [];
let names: string[] = [];
let click: ReturnType<typeof vi.spyOn>;

const exportCalls = () => request.mock.calls.filter((call) => String(call[0]).includes("catalog/export")).map((call) => call[1] as Init);

const respond = () => {
  const next = pages.shift();
  if (next && typeof next === "object" && "reject" in next) return Promise.reject((next as { reject: unknown }).reject);
  return Promise.resolve(next as never);
};

const open = async () => {
  const user = userEvent.setup();
  renderUi();
  await screen.findAllByText("Zyrtec");
  await user.click(screen.getByRole("button", { name: "Export" }));
  return { user, dialog: await screen.findByRole("dialog") };
};

describe("catalog export", () => {
  beforeEach(() => {
    Element.prototype.hasPointerCapture = Element.prototype.hasPointerCapture || (() => false);
    Element.prototype.scrollIntoView = Element.prototype.scrollIntoView || (() => {});
    resetCatalogMocks();
    state.list = [row("fam-1", "Panadol"), row("fam-2", "Zyrtec")];
    [pages, held, hold, blobs, names] = [[], [], false, [], []];
    const base = request.getMockImplementation();
    if (!base) throw new Error("catalog mocks not wired");
    request.mockImplementation((url: string, init?: unknown) => {
      if (!url.includes("catalog/export")) return base(url, init as never);
      return hold ? new Promise((resolve, reject) => held.push(() => void respond().then(resolve, reject))) : respond();
    });
    URL.createObjectURL = vi.fn((blob: Blob) => (blobs.push(blob), "blob:catalog"));
    URL.revokeObjectURL = vi.fn();
    click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      names.push(this.download);
    });
  });

  afterEach(() => click.mockRestore());

  it("opens with CSV chosen, both data boxes unchecked, no warning, and the filters in words", async () => {
    nav.url = "search=Pan&status=archived";
    const { dialog } = await open();

    expect(within(dialog).getByRole("radio", { name: "CSV" })).toBeChecked();
    expect(within(dialog).getByRole("checkbox", { name: "Include price statistics" })).not.toBeChecked();
    expect(within(dialog).getByRole("checkbox", { name: "Include store names" })).not.toBeChecked();
    expect(within(dialog).queryByText(EXPORT_WARNING)).not.toBeInTheDocument();
    expect(within(dialog).getByText(/Exports the products matching your current filters: archived, matching “Pan”\./)).toBeInTheDocument();
    expect(within(dialog).getByText(/About 2 products, one row per pack size\./)).toBeInTheDocument();
  });

  it.each(["Include price statistics", "Include store names"])("warns about commercial data once %s is ticked", async (name) => {
    const { user, dialog } = await open();

    await user.click(within(dialog).getByRole("checkbox", { name }));

    expect(within(dialog).getByRole("note")).toHaveTextContent(EXPORT_WARNING);
  });

  it("builds the CSV in the browser from the paged feed and downloads it without putting a token in a URL", async () => {
    nav.url = "source=NAFDAC";
    pages = [
      { export_id: EXPORT_ID, columns: ["variant_id", "brand", "stores"], rows: [{ variant_id: "v1", brand: "@SUM(A1)", stores: "Lagos" }], next_after: "v1", total_estimate: 2 },
      { export_id: EXPORT_ID, rows: [{ variant_id: "v2", brand: "Zyrtec", stores: null }], next_after: null },
    ];
    const { user, dialog } = await open();
    expect(within(dialog).getByText(BROWSER_BUILD_NOTE)).toBeInTheDocument();

    await user.click(within(dialog).getByRole("checkbox", { name: "Include store names" }));
    await user.click(within(dialog).getByRole("button", { name: "Export" }));

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Export ready"));
    const calls = exportCalls();
    expect(calls).toHaveLength(2);
    expect(calls[0]).toMatchObject({
      method: "POST",
      body: { format: "json", limit: 500, include_price_stats: false, include_store_names: true, filters: { search: null, missing: null, status: "active", source: "NAFDAC" } },
    });
    expect(calls[1].body).toEqual({ format: "json", limit: 500, after: "v1", export_id: EXPORT_ID });
    expect(request.mock.calls.filter((c) => String(c[0]).includes("catalog/export")).map((c) => c[0])).toEqual(["admin/catalog/export", "admin/catalog/export"]);
    expect([...new Uint8Array(await blobs[0].arrayBuffer()).slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(await blobs[0].text()).toBe('"variant_id","brand","stores"\r\n"v1","\'@SUM(A1)","Lagos"\r\n"v2","Zyrtec",\r\n');
    expect(names[0]).toMatch(/^dumosrx-catalog-\d{4}-\d{2}-\d{2}-\d{4}\.csv$/);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it.each(["CSV", "XLSX (Excel)"])("saves nothing when a later %s page fails", async (format) => {
    pages = [
      { export_id: EXPORT_ID, columns, rows: [exportRow()], next_after: "v1", total_estimate: 2 },
      { reject: { response: { status: 500, data: { message: "SQLSTATE[HY000] secret" } } } },
    ];
    const { user, dialog } = await open();
    await user.click(within(dialog).getByRole("radio", { name: format }));

    await user.click(within(dialog).getByRole("button", { name: "Export" }));

    expect(await within(dialog).findByRole("alert")).toHaveTextContent("The export failed. Try again.");
    expect(blobs).toHaveLength(0);
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("pages the XLSX export until next_after is null and saves a workbook that reads back", async () => {
    pages = [
      { export_id: EXPORT_ID, columns, rows: [exportRow({ brand: '=HYPERLINK("http://evil","x")' })], next_after: "v1", total_estimate: 2 },
      { export_id: EXPORT_ID, rows: [exportRow({ variant_id: "v2", brand: "Zyrtec", price_min: null, price_avg: null, price_max: null, currency: null, priced_stores: null })], next_after: null },
    ];
    const { user, dialog } = await open();

    await user.click(within(dialog).getByRole("radio", { name: "XLSX (Excel)" }));
    await user.click(within(dialog).getByRole("checkbox", { name: "Include price statistics" }));
    await user.click(within(dialog).getByRole("button", { name: "Export" }));

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Export ready"));
    const calls = exportCalls();
    expect(calls).toHaveLength(2);
    expect(calls[0].body).toMatchObject({ format: "json", limit: 500, include_price_stats: true, include_store_names: false });
    expect(calls[1].body).toEqual({ format: "json", limit: 500, after: "v1", export_id: EXPORT_ID });
    expect(names[0]).toMatch(/^dumosrx-catalog-\d{4}-\d{2}-\d{2}-\d{4}\.xlsx$/);

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await blobs[0].arrayBuffer());
    const sheet = workbook.getWorksheet("Catalog");
    if (!sheet) throw new Error("missing sheet");
    expect(sheet.getRow(1).values).toEqual([undefined, ...columns]);
    expect(sheet.getRow(1).font?.bold).toBe(true);
    expect(sheet.views[0]).toMatchObject({ state: "frozen", ySplit: 1 });
    expect(sheet.getCell("C2").value).toBe(`'=HYPERLINK("http://evil","x")`);
    expect(sheet.getCell("G2").value).toBe(150.5);
    expect(sheet.getCell("C3").value).toBe("Zyrtec");
    expect(sheet.getCell("G3").value).toBeNull();
    expect(sheet.rowCount).toBe(3);
  });

  it("shows rows fetched and stops paging when cancelled", async () => {
    pages = [{ export_id: EXPORT_ID, columns, rows: [exportRow()], next_after: "v1", total_estimate: 3 }, { export_id: EXPORT_ID, rows: [exportRow({ variant_id: "v2" })], next_after: "v2" }];
    const { user, dialog } = await open();
    await user.click(within(dialog).getByRole("radio", { name: "XLSX (Excel)" }));
    hold = true;
    await user.click(within(dialog).getByRole("button", { name: "Export" }));
    held.shift()?.();
    expect(await within(dialog).findByText("Fetched 1 of about 3 rows")).toBeInTheDocument();
    await waitFor(() => expect(held).toHaveLength(1));

    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    held.shift()?.();

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(exportCalls()).toHaveLength(2);
    expect(exportCalls()[1].signal?.aborted).toBe(true);
    expect(blobs).toHaveLength(0);
    expect(toast.success).not.toHaveBeenCalled();
  });

  it.each([
    [500, "The export failed. Try again."],
    [403, "Only a Super Admin can export the catalog."],
    [422, "The export was not accepted. Refresh the page and try again."],
    [429, "Too many exports started. Wait a minute, then try again."],
  ])("shows fixed text for a %s and never the server's words", async (status, text) => {
    pages = [{ reject: { response: { status, data: { message: "SQLSTATE[42S02] select * from secret_table" } } } }];
    const { user, dialog } = await open();

    await user.click(within(dialog).getByRole("button", { name: "Export" }));

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(text);
    expect(document.body.textContent).not.toMatch(/SQLSTATE|secret_table/);
    expect(blobs).toHaveLength(0);
  });

  it("runs one export at a time", async () => {
    pages = [{ export_id: EXPORT_ID, columns, rows: [exportRow()], next_after: null, total_estimate: 1 }];
    hold = true;
    const { user, dialog } = await open();

    await user.click(within(dialog).getByRole("button", { name: "Export" }));
    const busy = within(dialog).getByRole("button", { name: "Exporting…" });
    expect(busy).toBeDisabled();
    await user.click(busy);
    held.shift()?.();

    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
    expect(exportCalls()).toHaveLength(1);
  });

  it("remembers nothing between openings and stores nothing in localStorage", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    onTestFinished(() => setItem.mockRestore());
    const { user, dialog } = await open();
    await user.click(within(dialog).getByRole("checkbox", { name: "Include price statistics" }));
    await user.click(within(dialog).getByRole("radio", { name: "XLSX (Excel)" }));
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));

    await user.click(screen.getByRole("button", { name: "Export" }));
    const again = await screen.findByRole("dialog");

    expect(within(again).getByRole("checkbox", { name: "Include price statistics" })).not.toBeChecked();
    expect(within(again).getByRole("radio", { name: "CSV" })).toBeChecked();
    expect(setItem.mock.calls.filter(([key]) => /export/i.test(String(key)))).toEqual([]);
  });

  it.each([[20001, true], [20000, false]])("suggests CSV for an XLSX export of %s products: %s", async (total, shown) => {
    const user = userEvent.setup();
    const filters: CatalogFilters = { search: "", missing: "", status: "active", source: "", page: 1, perPage: 50 };
    renderUi(<CatalogExportButton filters={filters} total={total} />);
    await user.click(screen.getByRole("button", { name: "Export" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).queryByText(LARGE_XLSX_NOTE)).not.toBeInTheDocument();

    await user.click(within(dialog).getByRole("radio", { name: "XLSX (Excel)" }));

    expect(Boolean(within(dialog).queryByText(LARGE_XLSX_NOTE))).toBe(shown);
    expect(LARGE_XLSX_NOTE).toMatch(/More than 20,000 products match/);
  });

  it("is hidden from roles below Super Admin", () => {
    asRole("agent");
    const filters: CatalogFilters = { search: "", missing: "", status: "active", source: "", page: 1, perPage: 50 };

    renderUi(<CatalogExportButton filters={filters} total={2} />);

    expect(screen.queryByRole("button", { name: "Export" })).not.toBeInTheDocument();
  });
});
