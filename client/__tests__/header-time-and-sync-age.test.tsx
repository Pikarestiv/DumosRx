import { describe, it, expect, vi, afterEach } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { compactSyncAge } from "@/lib/utils/date-utils";
import { LiveClock } from "@/components/dashboard/live-clock";

describe("compactSyncAge", () => {
  it("keeps the sidebar sync line short enough not to be cut off", () => {
    expect(compactSyncAge("about 5 minutes")).toBe("5 min");
    expect(compactSyncAge("less than a minute")).toBe("1 min");
    expect(compactSyncAge("1 minute")).toBe("1 min");
    expect(compactSyncAge("about 2 hours")).toBe("2 h");
    expect(compactSyncAge("3 days")).toBe("3 days");
  });
});

describe("LiveClock", () => {
  afterEach(() => vi.useRealTimers());

  it("shows hours and minutes without ticking seconds", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 15, 16, 54, 24));
    render(<LiveClock />);
    act(() => {
      vi.advanceTimersByTime(0);
    });
    const text = screen.getByText(/16:54|04:54/).textContent ?? "";
    expect(text).not.toMatch(/:24/);
  });
});
