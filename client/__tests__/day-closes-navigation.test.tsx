import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { parseDayParam } from "@/lib/hooks/use-day-closes";
import { FleetStatsTable } from "@/components/settings/store/fleet-stats-table";

describe("parseDayParam", () => {
  it("opens a past or current day from the link", () => {
    expect(parseDayParam("2026-12-15", "2026-12-15")).toBe("2026-12-15");
    expect(parseDayParam("2026-11-30", "2026-12-15")).toBe("2026-11-30");
  });

  it("ignores a future day, a malformed value and no value", () => {
    expect(parseDayParam("2026-12-16", "2026-12-15")).toBeNull();
    expect(parseDayParam("15/12/2026", "2026-12-15")).toBeNull();
    expect(parseDayParam("2026-12-15'--", "2026-12-15")).toBeNull();
    expect(parseDayParam(null, "2026-12-15")).toBeNull();
  });
});

describe("FleetStatsTable branch sales", () => {
  it("never shows an offline branch's missing figure as a number", () => {
    render(
      <FleetStatsTable
        stores={[
          { id: "a", name: "Main", status: "online", sales: "₦43,300" },
          { id: "b", name: "Branch 2", status: "offline", sales: "₦9,000" },
          { id: "c", name: "Branch 3", status: "offline" },
        ]}
      />,
    );
    const rows = screen.getAllByRole("row").map((r) => r.textContent ?? "");
    expect(rows.find((r) => r.includes("Main"))).not.toContain("last sync");
    expect(rows.find((r) => r.includes("Branch 2"))).toContain("as of its last sync");
    expect(rows.find((r) => r.includes("Branch 3"))).toContain("Not synced");
  });
});
