import { describe, it, expect } from "vitest";
import { dailyCloseHref, resolveDailyCloseView } from "@/lib/hooks/use-day-closes";

const view = (query: string) => resolveDailyCloseView(new URLSearchParams(query), "2026-12-15");

describe("resolveDailyCloseView", () => {
  it("opens today's close when no day is given", () => {
    expect(view("tab=daily_close")).toEqual({ mode: "day", day: "2026-12-15" });
  });

  it("opens the linked day", () => {
    expect(view("tab=daily_close&day=2026-12-10")).toEqual({ mode: "day", day: "2026-12-10" });
  });

  it("falls back to today for a future or malformed day", () => {
    expect(view("tab=daily_close&day=2026-12-16")).toEqual({ mode: "day", day: "2026-12-15" });
    expect(view("tab=daily_close&day=15/12/2026")).toEqual({ mode: "day", day: "2026-12-15" });
  });

  it("shows the list of days only when asked for", () => {
    expect(view("tab=daily_close&view=days")).toEqual({ mode: "list" });
    expect(view("tab=daily_close&view=days&day=2026-12-10")).toEqual({ mode: "list" });
  });
});

describe("dailyCloseHref", () => {
  it("links today without a date, so the link stays on today after midnight", () => {
    expect(dailyCloseHref({ day: "2026-12-15" }, "2026-12-15")).toBe("/reports?tab=daily_close");
  });

  it("links another day by its date and the list by view=days", () => {
    expect(dailyCloseHref({ day: "2026-12-10" }, "2026-12-15")).toBe("/reports?tab=daily_close&day=2026-12-10");
    expect(dailyCloseHref("list", "2026-12-15")).toBe("/reports?tab=daily_close&view=days");
  });
});
