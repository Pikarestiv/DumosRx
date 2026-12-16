import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, renderHook } from "@testing-library/react";

const permissions = new Set<string>();
const downloaded: Blob[] = [];

vi.mock("@/lib/hooks/use-permissions", () => ({
  useHasPermission: (key: string) => permissions.has(key),
}));
vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({ storeProfile: { name: "Test Store", uppercase_display_enabled: 0 } }),
}));
vi.mock("@/lib/hooks/use-bi-data", () => ({ useBIData: () => ({}) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/db/queries/reports", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db/queries/reports")>()),
  fetchStockBatchReportData: vi.fn(() => Promise.resolve([
    { Product: "Paracetamol", "Stock Qty": 100, "Cost Price": 50, "Selling Price": 100, "Stock Value": 5000 },
  ])),
}));
vi.mock("@/lib/utils/download-blob", () => ({
  downloadBlob: (blob: Blob) => {
    downloaded.push(blob);
    return blob.size;
  },
  openBlobForPrint: vi.fn(),
}));

import { useBusinessIntelligenceDashboard } from "@/lib/hooks/use-business-intelligence-dashboard";

async function exportStockCsv(): Promise<string> {
  const { result } = renderHook(() => useBusinessIntelligenceDashboard("stock_batches"));
  await act(async () => result.current.handleExportReports("csv"));
  return downloaded[0].text();
}

describe("Analytics CSV export respects view_cost_fields", () => {
  beforeEach(() => {
    permissions.clear();
    downloaded.length = 0;
    localStorage.clear();
  });

  it("leaves cost columns out for a role without view_cost_fields", async () => {
    const csv = await exportStockCsv();
    expect(csv).toContain("Paracetamol");
    expect(csv).not.toContain("Cost Price");
    expect(csv).not.toContain("Stock Value");
    expect(csv).not.toContain("5000");
  });

  it("includes cost columns for a role with view_cost_fields", async () => {
    permissions.add("view_cost_fields");
    const csv = await exportStockCsv();
    expect(csv).toContain("Cost Price");
    expect(csv).toContain("5000");
  });
});
