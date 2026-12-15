import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, renderHook } from "@testing-library/react";

const exportReportCsv = vi.fn(async (..._args: unknown[]) => {});
const downloadReportPdf = vi.fn(async (..._args: unknown[]) => {});
const printReport = vi.fn(async (..._args: unknown[]) => {});

vi.mock("@/lib/hooks/use-report-export", () => ({ useReportExport: () => ({ exportReportCsv, downloadReportPdf, printReport }) }));
vi.mock("@/lib/hooks/use-bi-data", () => ({ useBIData: () => ({}) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { useBusinessIntelligenceDashboard } from "@/lib/hooks/use-business-intelligence-dashboard";

describe("Analytics export follows the active sub-tab", () => {
  beforeEach(() => {
    exportReportCsv.mockClear();
    downloadReportPdf.mockClear();
    printReport.mockClear();
  });

  it.each([
    ["sales", "sales", "Sales Report"],
    ["profit-loss", "profit-loss", "Profit & Loss"],
    ["stock_batches", "stock_batches", "Inventory Valuation Report"],
    ["customers", "customers", "Customer Report"],
  ])("on %s it exports the %s report", async (tab, reportId, label) => {
    const { result } = renderHook(() => useBusinessIntelligenceDashboard(tab));
    expect(result.current.exportLabel).toBe(label);
    await act(async () => result.current.handleExportReports("csv"));
    expect(exportReportCsv).toHaveBeenCalledWith(reportId, expect.anything(), expect.anything(), expect.anything());
  });

  it("sends PDF and print to the PDF builders for the active tab's report", async () => {
    const { result } = renderHook(() => useBusinessIntelligenceDashboard("customers"));
    await act(async () => result.current.handleExportReports("pdf"));
    await act(async () => result.current.handleExportReports("print"));
    expect(downloadReportPdf).toHaveBeenCalledWith("customers", expect.anything(), expect.anything(), expect.anything());
    expect(printReport).toHaveBeenCalledWith("customers", expect.anything(), expect.anything(), expect.anything());
  });

  it.each(["staff", "branches"])("on %s there is no matching report, so nothing is exported", async (tab) => {
    const { result } = renderHook(() => useBusinessIntelligenceDashboard(tab));
    expect(result.current.exportLabel).toBeNull();
    await act(async () => result.current.handleExportReports("csv"));
    expect(exportReportCsv).not.toHaveBeenCalled();
  });
});
