import { describe, it, expect, beforeEach } from "vitest";
import { useTimeFormatPreference } from "@/lib/store/use-time-format-preference";

beforeEach(() => useTimeFormatPreference.getState().setTimeFormat("24h"));
import {
  describeReportFreshness,
  describeReportRun,
} from "@/lib/utils/report-run-description";

describe("describeReportFreshness", () => {
  it("names the last sync time and stays calm when nothing is waiting", () => {
    const result = describeReportFreshness({
      lastSyncAt: new Date(2026, 11, 15, 14, 43).toISOString(),
      pendingCount: 0,
    });
    expect(result).toEqual({ text: "Data as of the 15/12/2026 14:43 sync.", tone: "info" });
  });

  it("warns that unsynced changes from this device are included", () => {
    const result = describeReportFreshness({
      lastSyncAt: new Date(2026, 11, 15, 14, 43).toISOString(),
      pendingCount: 2,
    });
    expect(result.tone).toBe("warning");
    expect(result.text).toBe(
      "Data as of the 15/12/2026 14:43 sync. Includes 2 changes from this device that haven't synced yet.",
    );
  });

  it("uses the singular for one waiting change", () => {
    const result = describeReportFreshness({
      lastSyncAt: new Date(2026, 11, 15, 9, 5).toISOString(),
      pendingCount: 1,
    });
    expect(result.text).toContain("Includes 1 change from this device that hasn't synced yet.");
  });

  it("says when this device has never synced rather than inventing a time", () => {
    const result = describeReportFreshness({ lastSyncAt: null, pendingCount: 0 });
    expect(result.tone).toBe("warning");
    expect(result.text).toBe(
      "This device hasn't synced yet, so the report only shows what was recorded on it.",
    );
  });

  it("treats an unreadable sync time like no sync", () => {
    expect(describeReportFreshness({ lastSyncAt: "garbage", pendingCount: 0 }).text).toMatch(
      /hasn't synced yet/,
    );
  });
});

describe("describeReportRun", () => {
  const generatedAt = new Date(2026, 11, 15, 14, 49);

  it("lists period, staff, method and store for a filterable report", () => {
    expect(
      describeReportRun({
        generatedAt,
        storeName: "Pikalocal Store",
        dateRange: { from: "2026-11-15", to: "2026-12-15" },
        staffName: undefined,
        paymentLabel: undefined,
        takesDateRange: true,
        takesSalesFilters: true,
      }),
    ).toBe(
      "Generated 15/12/2026 14:49 · 15/11/2026 – 15/12/2026 · All staff · All methods · Pikalocal Store",
    );
  });

  it("names a chosen staff member and method, and shows a single day once", () => {
    expect(
      describeReportRun({
        generatedAt,
        storeName: "Shop",
        dateRange: { from: "2026-12-15", to: "2026-12-15" },
        staffName: "Ada Obi",
        paymentLabel: "Cash",
        takesDateRange: true,
        takesSalesFilters: true,
      }),
    ).toBe("Generated 15/12/2026 14:49 · 15/12/2026 · Ada Obi · Cash · Shop");
  });

  it("calls an open range all time", () => {
    expect(
      describeReportRun({
        generatedAt,
        storeName: "Shop",
        dateRange: {},
        takesDateRange: true,
        takesSalesFilters: false,
      }),
    ).toBe("Generated 15/12/2026 14:49 · All time · Shop");
  });

  it("marks a snapshot report as current stock rather than a period", () => {
    expect(
      describeReportRun({
        generatedAt,
        storeName: "Shop",
        dateRange: { from: "2026-11-15", to: "2026-12-15" },
        takesDateRange: false,
        takesSalesFilters: false,
      }),
    ).toBe("Generated 15/12/2026 14:49 · As at generation · Shop");
  });
});
