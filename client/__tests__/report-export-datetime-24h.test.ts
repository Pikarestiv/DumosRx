import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook } from "@testing-library/react";
import { useTimeFormatPreference } from "@/lib/store/use-time-format-preference";

vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({ storeProfile: { name: "Test Store", uppercase_display_enabled: 0, currency: "NGN" } }),
}));

const salesRows = vi.hoisted(() => ({ current: [] as Record<string, unknown>[] }));
const expenseRows = vi.hoisted(() => ({ current: [] as Record<string, unknown>[] }));
vi.mock("@/lib/db/queries/reports", () => ({
  fetchSalesReportData: vi.fn(() => Promise.resolve(salesRows.current)),
  fetchStockBatchReportData: vi.fn(() => Promise.resolve([])),
  fetchProfitLossReportData: vi.fn(() => Promise.resolve([])),
  fetchCustomerReportData: vi.fn(() => Promise.resolve([])),
  fetchExpensesReportData: vi.fn(() => Promise.resolve(expenseRows.current)),
  fetchTopSellersReportData: vi.fn(() => Promise.resolve([])),
}));

const pdfInputs = vi.hoisted(() => [] as { rows: Record<string, unknown>[] }[]);
vi.mock("@/lib/utils/report-pdf", () => ({
  generateReportPdfBlob: vi.fn((input: { rows: Record<string, unknown>[] }) => {
    pdfInputs.push(input);
    return Promise.resolve(new Blob(["%PDF"], { type: "application/pdf" }));
  }),
}));

const downloads = vi.hoisted(() => [] as { blob: Blob; filename: string }[]);
vi.mock("@/lib/utils/download-blob", () => ({
  downloadBlob: vi.fn((blob: Blob, filename: string) => {
    downloads.push({ blob, filename });
    return blob.size;
  }),
  openBlobForPrint: vi.fn(),
}));

const sale = (date: unknown) => ({ "Transaction #": "TXN-1", Date: date, Items: "panadol" });

async function exportHook() {
  const { useReportExport } = await import("@/lib/hooks/use-report-export");
  return renderHook(() => useReportExport()).result.current;
}

async function pdfDates(): Promise<unknown[]> {
  await (await exportHook()).downloadReportPdf("sales");
  return pdfInputs[pdfInputs.length - 1].rows.map((row) => row.Date);
}

async function csvText(): Promise<string> {
  await (await exportHook()).exportReportCsv("sales");
  const csv = downloads.find((d) => d.filename.endsWith(".csv"));
  if (!csv) throw new Error("no CSV was downloaded");
  return csv.blob.text();
}

describe("report export date-time columns", () => {
  beforeEach(() => {
    localStorage.clear();
    pdfInputs.length = 0;
    downloads.length = 0;
    salesRows.current = [sale("2026-12-22T13:43:00")];
    expenseRows.current = [];
    useTimeFormatPreference.setState(useTimeFormatPreference.getInitialState(), true);
  });

  it("stay on 24-hour dd/MM/yyyy HH:mm in the rows CSV is built from, under the default 12-hour preference", async () => {
    expect(useTimeFormatPreference.getState().timeFormat).toBe("12h");
    const rows = await (await exportHook()).getRows("sales");
    expect(rows[0].Date).toBe("22/12/2026 13:43");
  });

  it("keeps the CSV file 24-hour under the 12-hour preference", async () => {
    salesRows.current = [sale("2026-12-22T13:43:00"), sale("2026-12-22T00:05:00")];
    const csv = await csvText();
    expect(csv).toContain("22/12/2026 13:43");
    expect(csv).toContain("22/12/2026 00:05");
    expect(csv).not.toMatch(/\b(AM|PM)\b/);
  });

  it.each<[string, string, string]>([
    ["afternoon", "2026-12-22T13:43:00", "22/12/2026 01:43 PM"],
    ["just after midnight", "2026-12-22T00:05:00", "22/12/2026 12:05 AM"],
    ["noon", "2026-12-22T12:00:00", "22/12/2026 12:00 PM"],
    ["a minute before midnight", "2026-12-22T23:59:00", "22/12/2026 11:59 PM"],
  ])("shows %s in the PDF table as 12-hour by default", async (_label, raw, shown) => {
    salesRows.current = [sale(raw)];
    expect(await pdfDates()).toEqual([shown]);
  });

  it("shows the PDF table in 24-hour when the device prefers 24-hour", async () => {
    useTimeFormatPreference.setState({ timeFormat: "24h" });
    salesRows.current = [sale("2026-12-22T13:43:00"), sale("2026-12-22T00:05:00"), sale("2026-12-22T12:00:00")];
    expect(await pdfDates()).toEqual(["22/12/2026 13:43", "22/12/2026 00:05", "22/12/2026 12:00"]);
  });

  it("leaves an empty cell for a blank or unreadable date and passes non-text values through untouched", async () => {
    salesRows.current = [sale(""), sale("not a date"), sale(null), sale(undefined)];
    expect(await pdfDates()).toEqual(["", "", null, undefined]);
  });

  it("keeps calendar-only date columns date-only in the PDF", async () => {
    expenseRows.current = [{ Date: "2026-12-22", Category: "Rent", Amount: 1000 }];
    await (await exportHook()).downloadReportPdf("expenses");
    expect(pdfInputs[0].rows[0].Date).toBe("22/12/2026");
  });

  it("does not change the CSV after a PDF of the same report was made", async () => {
    await pdfDates();
    expect(await csvText()).toContain("22/12/2026 13:43");
  });
});
