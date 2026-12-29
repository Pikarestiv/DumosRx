import { describe, it, expect } from "vitest";
import { reportAge } from "@/lib/admin/report-age";

const NOW = new Date("2026-11-17T12:00:00Z");
const ago = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString();

describe("reportAge", () => {
  it("reads in minutes, hours and days", () => {
    expect(reportAge(ago(0), NOW)?.label).toBe("just now");
    expect(reportAge(ago(12), NOW)?.label).toBe("12 min ago");
    expect(reportAge(ago(3 * 60), NOW)?.label).toBe("3 h ago");
    expect(reportAge(ago(24 * 60), NOW)?.label).toBe("1 day ago");
    expect(reportAge(ago(50 * 60), NOW)?.label).toBe("2 days ago");
  });

  it("calls a reading old from six hours", () => {
    expect(reportAge(ago(5 * 60 + 59), NOW)?.old).toBe(false);
    expect(reportAge(ago(6 * 60), NOW)?.old).toBe(true);
  });

  it("returns nothing for an unreadable timestamp", () => {
    expect(reportAge("not a date", NOW)).toBeNull();
  });
});
