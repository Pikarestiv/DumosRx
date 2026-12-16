import { describe, it, expect } from "vitest";
import { fleetExportRows, rowsToCsv, staffExportRows, STAFF_EXPORT_HEADERS } from "@/lib/utils/table-export";
import type { StaffSummary } from "@/lib/db/queries/analytics-insights";
import type { FleetStore } from "@/lib/types/store";

describe("rowsToCsv", () => {
  it("quotes cells containing commas, quotes or newlines", () => {
    expect(rowsToCsv(["A", "B"], [{ A: 'say "hi"', B: "x,y" }])).toBe('A,B\n"say ""hi""","x,y"');
  });

  it("stops text cells running as spreadsheet formulas but leaves negative numbers alone", () => {
    const csv = rowsToCsv(["Staff", "Total"], [{ Staff: '=HYPERLINK("x")', Total: -250 }, { Staff: "@SUM(A1)", Total: 0 }]);
    expect(csv).toBe(`Staff,Total\n"'=HYPERLINK(""x"")",-250\n'@SUM(A1),0`);
  });

  it("quotes a cell holding a carriage return", () => {
    expect(rowsToCsv(["A"], [{ A: "line\rbreak" }])).toBe('A\n"line\rbreak"');
  });
});

describe("staffExportRows", () => {
  const staff = { id: "1", name: "Ada", sales: 4, total: 10000, refunds: 500, discounts: 0, paidOut: 0 } as StaffSummary;

  it("computes the average and keeps zero columns as zero", () => {
    const [row] = staffExportRows([staff], (v) => v);
    expect(STAFF_EXPORT_HEADERS.every((h) => h in row)).toBe(true);
    expect(row.Average).toBe(2500);
    expect(row.Discounts).toBe(0);
  });

  it("falls back to a name for unnamed staff and a zero average for no sales", () => {
    const [row] = staffExportRows([{ ...staff, name: "", sales: 0, total: 0 }], (v) => v);
    expect(row.Staff).toBe("Unnamed staff");
    expect(row.Average).toBe(0);
  });
});

describe("fleetExportRows", () => {
  const store = (overrides: Partial<FleetStore>) => ({ id: "s", name: "Main", status: "online", lastSync: "5 minutes ago", sales: "₦1,000.00", ...overrides }) as FleetStore;

  it("never shows an offline branch's figure without saying when it was last synced", () => {
    expect(fleetExportRows([store({ status: "offline" })])[0]["Total Sales"]).toBe("₦1,000.00 (as of its last sync)");
  });

  it("says Not synced when an offline branch has no figure", () => {
    expect(fleetExportRows([store({ status: "offline", sales: undefined })])[0]["Total Sales"]).toBe("Not synced");
  });
});
