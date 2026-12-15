import { describe, it, expect } from "vitest";
import { findReportEntry, getReportCatalog } from "@/lib/constants/report-catalog";

const ids = (groups: ReturnType<typeof getReportCatalog>) =>
  groups.flatMap((g) => g.reports.map((r) => r.id));

describe("getReportCatalog", () => {
  it("lists every report, grouped by area, for a full-access viewer", () => {
    const catalog = getReportCatalog({ canViewFinancialReports: true, canViewCost: true });
    expect(catalog.map((g) => g.area)).toEqual(["Sales", "Inventory", "Customers", "Finance"]);
    expect(ids(catalog).sort()).toEqual(
      ["customers", "expenses", "profit-loss", "sales", "stock_batches", "top_sellers"].sort(),
    );
  });

  it("drops Profit & loss without view_financial_reports and keeps the rest", () => {
    const catalog = getReportCatalog({ canViewFinancialReports: false, canViewCost: true });
    expect(ids(catalog)).not.toContain("profit-loss");
    expect(ids(catalog)).toHaveLength(5);
  });

  it("names the stock report by what the viewer may see", () => {
    const withCost = findReportEntry(getReportCatalog({ canViewFinancialReports: true, canViewCost: true }), "stock_batches");
    const withoutCost = findReportEntry(getReportCatalog({ canViewFinancialReports: true, canViewCost: false }), "stock_batches");
    expect(withCost?.title).toBe("Inventory valuation");
    expect(withoutCost?.title).toBe("Stock levels");
    expect(withoutCost?.description).not.toMatch(/cost/i);
  });
});

describe("findReportEntry", () => {
  const catalog = getReportCatalog({ canViewFinancialReports: false, canViewCost: true });

  it("will not resolve a report the viewer can't see, even from a shared link", () => {
    expect(findReportEntry(catalog, "profit-loss")).toBeUndefined();
  });

  it("ignores unknown and prototype keys from the URL", () => {
    expect(findReportEntry(catalog, "constructor")).toBeUndefined();
    expect(findReportEntry(catalog, "__proto__")).toBeUndefined();
    expect(findReportEntry(catalog, null)).toBeUndefined();
  });
});
