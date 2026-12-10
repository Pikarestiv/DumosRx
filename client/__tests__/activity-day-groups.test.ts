import { describe, it, expect } from "vitest";
import { groupActivityByDay } from "@/components/settings/staff/activity-day-groups";

const now = new Date(2026, 11, 10, 15, 0);
const at = (y: number, m: number, d: number, h: number) => new Date(y, m, d, h, 0).toISOString();

describe("groupActivityByDay", () => {
  it("labels today TODAY and earlier days with weekday, day and month, keeping row order", () => {
    const groups = groupActivityByDay(
      [
        { id: "a", created_at: at(2026, 11, 10, 10) },
        { id: "b", created_at: at(2026, 11, 10, 9) },
        { id: "c", created_at: at(2026, 11, 3, 7) },
      ],
      now,
    );

    expect(groups.map((g) => [g.label, g.rows.map((r) => r.id)])).toEqual([
      ["TODAY", ["a", "b"]],
      ["THU 3 DEC", ["c"]],
    ]);
  });

  it("adds the year for another year and keeps rows with no or bad dates under one heading", () => {
    const groups = groupActivityByDay(
      [{ id: "old", created_at: at(2025, 11, 31, 23) }, { id: "none" }, { id: "bad", created_at: "not a date" }],
      now,
    );

    expect(groups.map((g) => [g.label, g.rows.map((r) => r.id)])).toEqual([
      ["WED 31 DEC 2025", ["old"]],
      ["UNKNOWN DATE", ["none", "bad"]],
    ]);
  });

  it("returns no groups for no rows", () => {
    expect(groupActivityByDay([], now)).toEqual([]);
  });
});
