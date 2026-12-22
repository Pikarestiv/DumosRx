import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import initSqlJs, { type Database } from "sql.js";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { buildLedgerXlsx } from "./fixtures/ledger-import-fixture";
import { ImportMappingDialog } from "@/components/stock-batch/import-mapping-dialog";
import { ImportPreviewStep } from "@/components/stock-batch/import/import-preview-step";
import { buildImportPlan } from "@/lib/product-import/import-plan";

const downloadBlobMock = vi.fn();

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));

vi.mock("@/lib/utils/download-blob", () => ({
  downloadBlob: (...args: unknown[]) => downloadBlobMock(...args),
}));

vi.mock("@/lib/context/auth-context", () => ({
  useAuth: () => ({ user: { id: "user-1", role: "store_owner", device_label: "Main Till" } }),
}));

vi.mock("@/hooks/use-media-query", () => ({
  useMediaQuery: () => true,
}));

vi.mock("@/lib/hooks/use-hydrated", () => ({
  useHydrated: () => true,
}));

describe("Phase 5: Import preview UI integration (real hooks & SQLite)", () => {
  let db: Database;
  let core: typeof import("@/lib/db/core");

  beforeAll(async () => {
    Element.prototype.scrollIntoView = vi.fn();
    core = await import("@/lib/db/core");
    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const { runSchemaMigrations, makeSqlJsAdapter } = await import("@/lib/db/schema-migrations");
    const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    await runSchemaMigrations(makeSqlJsAdapter(db));
    core.__setDatabaseForTesting(db);
  });

  beforeEach(() => {
    cleanup();
    downloadBlobMock.mockClear();
    core.setActiveStoreId("store-a");
    db.run(`
      DELETE FROM products; DELETE FROM categories; DELETE FROM suppliers;
      DELETE FROM stock_batches; DELETE FROM stock_movements;
      DELETE FROM stock_audits; DELETE FROM audit_logs; DELETE FROM _sync_queue;
    `);
  });

  it("renders ledger fixture counts, updates summary on untick, paginates 50 lines, resolves conflict, and exports preview CSV", async () => {
    const buffer = await buildLedgerXlsx();
    const file = new File([buffer], "ledger.xlsx", {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });

    render(<ImportMappingDialog open onOpenChange={vi.fn()} onImported={vi.fn()} />);

    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(fileInput, { target: { files: [file] } });

    const previewBtn = await screen.findByRole("button", { name: /Preview \d+ Row/i });
    fireEvent.click(previewBtn);

    const status = await screen.findByRole("status");
    expect(status.textContent).toContain("78 products to create");
    expect(status.textContent).toContain("1 conflicts");

    // Blocking conflict disables Import with accessible description.
    const importBtn = (await screen.findByRole("button", { name: "Import" })) as HTMLButtonElement;
    expect(importBtn.disabled).toBe(true);
    expect(importBtn.getAttribute("aria-describedby")).toBe("import-blocking-conflicts");

    // Pagination: 50 lines on page 1, move to page 2 via Next page button.
    const nextPageBtn = screen.getByRole("button", { name: "Next page" });
    fireEvent.click(nextPageBtn);
    expect(screen.getByText(/Page 2 of 2/i)).toBeTruthy();

    // Filter to Conflicts tab and exclude the conflict line -> Import becomes enabled.
    const conflictTab = screen.getByRole("tab", { name: /Conflicts \(1\)/i });
    fireEvent.mouseDown(conflictTab);
    fireEvent.click(conflictTab);
    const conflictCheckboxes = await screen.findAllByRole("checkbox", { name: /Include Barcode Beta/i });
    fireEvent.click(conflictCheckboxes[0]);

    await waitFor(() => {
      expect((screen.getByRole("button", { name: "Import" }) as HTMLButtonElement).disabled).toBe(false);
    });

    // Download preview CSV and verify its contents.
    fireEvent.click(screen.getByRole("button", { name: /Download preview \(CSV\)/i }));
    await waitFor(() => expect(downloadBlobMock).toHaveBeenCalledTimes(1));
    const [blob, filename] = downloadBlobMock.mock.calls[0] as [Blob, string];
    expect(filename).toMatch(/^import-preview-\d{2}-\d{2}-\d{4}_\d{4}\.csv$/);
    const csvText = await blob.text();
    expect(csvText).toContain("Invented Med 01");
  });

  it("changes the applied selling price in SQLite via the price chooser", async () => {
    const csv = [
      "Product Name,Selling Price,Stock Quantity,Expiry Date",
      "Price Split,600,5,01/04/2028",
      "Price Split,750,8,01/04/2029",
    ].join("\n");
    const file = new File([csv], "prices.csv", { type: "text/csv" });

    render(<ImportMappingDialog open onOpenChange={vi.fn()} onImported={vi.fn()} />);
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(fileInput, { target: { files: [file] } });

    fireEvent.click(await screen.findByRole("button", { name: /Preview 2 Row/i }));

    const triggers = await screen.findAllByRole("combobox", { name: /Choose selling price for Price Split/i });
    fireEvent.click(triggers[0]);
    fireEvent.click(await screen.findByRole("option", { name: "600" }));

    fireEvent.click(await screen.findByRole("button", { name: "Import" }));

    await screen.findByText(/Import complete/i);
    const price = db.exec("SELECT selling_price FROM products WHERE name = 'price split'")[0].values[0][0];
    expect(price).toBe(600);
  });

  it("parses show_online conflict choice 'No' as boolean false (0 in SQLite) and allows unticking a merged batch row", async () => {
    const csv = [
      "Product Name,Show in Online Store,Stock Quantity",
      "Online Toggle,Yes,4",
      "Online Toggle,No,6",
    ].join("\n");
    const file = new File([csv], "online.csv", { type: "text/csv" });

    render(<ImportMappingDialog open onOpenChange={vi.fn()} onImported={vi.fn()} />);
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(fileInput, { target: { files: [file] } });

    fireEvent.click(await screen.findByRole("button", { name: /Preview 2 Row/i }));

    // Untick row 2 of the merged batch (leaving row 3 with Qty 6 and Show Online = No).
    const row2Checks = await screen.findAllByRole("checkbox", { name: /Include row 2 of Online Toggle/i });
    fireEvent.click(row2Checks[0]);

    await waitFor(() => {
      expect(screen.getByRole("status").textContent).toContain("1 skipped");
    });

    // Re-include row 2 from the Skipped tab, then pick "No" in the show_online chooser.
    const skippedTab = screen.getByRole("tab", { name: /Skipped \(1\)/i });
    fireEvent.mouseDown(skippedTab);
    fireEvent.click(skippedTab);
    fireEvent.click(await screen.findByRole("checkbox", { name: /Re-include skipped row 2/i }));

    const allTab = screen.getByRole("tab", { name: /All \(1\)/i });
    fireEvent.mouseDown(allTab);
    fireEvent.click(allTab);

    const triggers = await screen.findAllByRole("combobox", { name: /Choose show_online for Online Toggle/i });
    fireEvent.click(triggers[0]);
    fireEvent.click(await screen.findByRole("option", { name: "No" }));

    fireEvent.click(await screen.findByRole("button", { name: "Import" }));
    await screen.findByText(/Import complete/i);

    const showOnline = db.exec("SELECT show_online FROM products WHERE name = 'online toggle'")[0].values[0][0];
    expect(showOnline).toBe(0);
  });

  it("shows the mostly-copies AlertDialog when >= 50% of rows are exact copies", async () => {
    const plan = buildImportPlan(
      [
        { sheetRow: 2, row: { name: "Copy Med", sellingPrice: 100, quantity: 2 } },
        { sheetRow: 3, row: { name: "Copy Med", sellingPrice: 100, quantity: 2 } },
        { sheetRow: 4, row: { name: "Copy Med", sellingPrice: 100, quantity: 2 } },
      ],
      [],
    );

    render(
      <ImportPreviewStep
        plan={plan}
        totalRows={3}
        updateStockForMatched={false}
        syncStale={false}
        previousRun={null}
        onToggleLine={vi.fn()}
        onToggleRow={vi.fn()}
        onToggleCopy={vi.fn()}
        onFieldChoice={vi.fn()}
        onToggleSuggestion={vi.fn()}
        onBack={vi.fn()}
        onConfirmImport={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Import" }));
    expect(await screen.findByRole("alertdialog")).toBeTruthy();
    expect(screen.getByText(/Over half of the rows/i)).toBeTruthy();
  });

  it("lets users raise preview rows per page up to 3000 and warns at >= 500 rows", async () => {
    const inputs = Array.from({ length: 60 }, (_, idx) => ({
      sheetRow: idx + 2,
      row: { name: `Bulk Item ${idx + 1}`, sellingPrice: 100, quantity: 2 },
    }));
    const plan = buildImportPlan(inputs, []);

    render(
      <ImportPreviewStep
        plan={plan}
        totalRows={60}
        updateStockForMatched={false}
        syncStale={false}
        previousRun={null}
        onToggleLine={vi.fn()}
        onToggleRow={vi.fn()}
        onToggleCopy={vi.fn()}
        onFieldChoice={vi.fn()}
        onToggleSuggestion={vi.fn()}
        onBack={vi.fn()}
        onConfirmImport={vi.fn()}
      />,
    );

    expect(screen.getByText(/Page 1 of 2/i)).toBeTruthy();
    expect(screen.queryByText(/may slow down this device/i)).toBeNull();

    const trigger = screen.getByRole("combobox", { name: /Rows per page/i });
    fireEvent.click(trigger);
    expect(await screen.findByRole("option", { name: "3000" })).toBeTruthy();
    fireEvent.click(screen.getByRole("option", { name: "500" }));

    expect(screen.getByText(/Page 1 of 1/i)).toBeTruthy();
    expect(screen.getByText(/Showing 500 rows at once may slow down this device/i)).toBeTruthy();

    fireEvent.click(screen.getByRole("combobox", { name: /Rows per page/i }));
    fireEvent.click(await screen.findByRole("option", { name: "50" }));
    expect(screen.queryByText(/may slow down this device/i)).toBeNull();
  });
});
