import { describe, expect, it } from "vitest";
import { DAY_CLOSES_HEADERS, dayClosesCsv } from "@/lib/utils/day-closes-export";
import type { DayCloseSummary } from "@/lib/db/queries/day-close-summaries";

const day = (overrides: Partial<DayCloseSummary>): DayCloseSummary => ({
  day: "2026-12-10",
  transactions: 2,
  totalSales: 5000,
  cash: 3000,
  transfer: 2000,
  card: 0,
  credit: 0,
  refunds: 0,
  paidOut: 0,
  ...overrides,
});

describe("dayClosesCsv", () => {
  it("writes the header row followed by one plain-number row per day", () => {
    const lines = dayClosesCsv([day({})]).split("\n");
    expect(lines[0]).toBe(DAY_CLOSES_HEADERS.join(","));
    expect(lines[1]).toBe("Thu 10/12/2026,2,5000,3000,2000,0,0,0,0");
  });

  it("keeps quiet days as rows of zeros so missing days stay visible", () => {
    const lines = dayClosesCsv([day({ day: "2026-12-11", transactions: 0, totalSales: 0, cash: 0, transfer: 0 })]).split("\n");
    expect(lines[1]).toBe("Fri 11/12/2026,0,0,0,0,0,0,0,0");
  });
});
