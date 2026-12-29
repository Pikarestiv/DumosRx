import { describe, it, expect } from "vitest";
import { dayLabel, mergeDays, timeRange } from "@/lib/admin/store-activity-format";
import type { StoreActivityEvent, StoreActivityPage } from "@/lib/types/admin-store-activity";

const event = (id: string, over: Partial<StoreActivityEvent> = {}): StoreActivityEvent => ({
  id,
  type: "sales",
  kind: "sales",
  icon: "sale",
  title: "1 sale",
  detail: "Chinedu",
  count: 1,
  start_time: "08:05",
  end_time: null,
  first_at: "2026-12-24T07:05:00+00:00",
  last_at: "2026-12-24T07:05:00+00:00",
  ...over,
});

const page = (days: StoreActivityPage["days"], next_cursor: string | null = null): StoreActivityPage => ({
  time_zone: "Africa/Lagos",
  store_today: "2026-12-24",
  currency: "NGN",
  days,
  next_cursor,
});

describe("dayLabel", () => {
  it("names the store's today and yesterday", () => {
    expect(dayLabel("2026-12-24", "2026-12-24")).toBe("Today");
    expect(dayLabel("2026-12-23", "2026-12-24")).toBe("Yesterday");
  });

  it("spells out older days in the store's current year without the year", () => {
    expect(dayLabel("2026-12-21", "2026-12-24")).toBe("Monday 21 December");
  });

  it("treats 31 December as yesterday on 1 January and adds the year to older days of the previous year", () => {
    expect(dayLabel("2026-12-31", "2027-01-01")).toBe("Yesterday");
    expect(dayLabel("2026-12-30", "2027-01-01")).toBe("Wednesday 30 December 2026");
  });

  it("returns an unreadable date as it came", () => {
    expect(dayLabel("not-a-date", "2026-12-24")).toBe("not-a-date");
    expect(dayLabel("", "2026-12-24")).toBe("");
  });
});

describe("timeRange", () => {
  it("shows a single time for a one-row event and a range for a run", () => {
    expect(timeRange(event("a"))).toBe("08:05");
    expect(timeRange(event("b", { start_time: "08:05", end_time: "09:12" }))).toBe("08:05 to 09:12");
  });
});

describe("mergeDays", () => {
  it("joins a day split across two pages into one, keeping event order", () => {
    const merged = mergeDays([
      page([{ date: "2026-12-24", events: [event("a")] }, { date: "2026-12-23", events: [event("b")] }], "c1"),
      page([{ date: "2026-12-23", events: [event("c")] }, { date: "2026-12-21", events: [event("d")] }]),
    ]);

    expect(merged.map((day) => day.date)).toEqual(["2026-12-24", "2026-12-23", "2026-12-21"]);
    expect(merged[1].events.map((e) => e.id)).toEqual(["b", "c"]);
  });

  it("returns no days for no pages or empty pages, and leaves the input pages untouched", () => {
    const first = page([{ date: "2026-12-24", events: [event("a")] }]);
    const second = page([{ date: "2026-12-24", events: [event("b")] }]);

    expect(mergeDays([])).toEqual([]);
    expect(mergeDays([page([])])).toEqual([]);
    mergeDays([first, second]);
    expect(first.days[0].events.map((e) => e.id)).toEqual(["a"]);
  });
});
