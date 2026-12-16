import { describe, it, expect } from "vitest";
import { defaultReportRange, lastDaysRange } from "@/lib/utils/date-range";

describe("shared report periods", () => {
  it("counts today as one of the last N days", () => {
    expect(lastDaysRange(30, new Date(2026, 11, 15, 18))).toEqual({ from: "2026-11-16", to: "2026-12-15" });
    expect(lastDaysRange(7, new Date(2026, 11, 15))).toEqual({ from: "2026-12-09", to: "2026-12-15" });
    expect(lastDaysRange(1, new Date(2026, 11, 15))).toEqual({ from: "2026-12-15", to: "2026-12-15" });
  });

  it("defaults every report surface to the same last 30 days", () => {
    expect(defaultReportRange(new Date(2026, 0, 10))).toEqual({ from: "2025-12-12", to: "2026-01-10" });
  });
});
