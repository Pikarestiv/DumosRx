import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { formatDateExact, formatDateLong, formatDateSafe } from "@/lib/utils/date-utils";
import { useTimeFormatPreference } from "@/lib/store/use-time-format-preference";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { LiveClock } from "@/components/dashboard/live-clock";
import { TimeFormatCard } from "@/components/settings/time-format-card";

const initialPreference = useTimeFormatPreference.getInitialState();

function storedPreference() {
  return JSON.parse(localStorage.getItem(STORAGE_KEYS.timeFormatPreference) ?? "{}").state;
}

beforeEach(() => {
  localStorage.clear();
  useTimeFormatPreference.setState(initialPreference, true);
});

afterEach(() => vi.useRealTimers());

describe("formatDateSafe time format", () => {
  const afternoon = new Date(2026, 11, 22, 13, 43, 7);

  it("defaults to 12-hour time", () => {
    expect(formatDateSafe(afternoon, "dd/MM/yyyy HH:mm")).toBe("22/12/2026 01:43 PM");
  });

  it("renders seconds with the meridiem in 12-hour mode", () => {
    expect(formatDateSafe(afternoon, "HH:mm:ss")).toBe("01:43:07 PM");
  });

  it("renders midnight as 12 AM and noon as 12 PM", () => {
    expect(formatDateSafe(new Date(2026, 11, 22, 0, 5), "HH:mm")).toBe("12:05 AM");
    expect(formatDateSafe(new Date(2026, 11, 22, 12, 0), "HH:mm")).toBe("12:00 PM");
  });

  it("keeps 24-hour output when 24-hour is chosen", () => {
    useTimeFormatPreference.getState().setTimeFormat("24h");
    expect(formatDateSafe(afternoon, "dd/MM/yyyy HH:mm")).toBe("22/12/2026 13:43");
    expect(formatDateSafe(new Date(2026, 11, 22, 0, 5), "HH:mm:ss")).toBe("00:05:00");
  });

  it("leaves calendar-only patterns untouched", () => {
    expect(formatDateSafe(afternoon, "dd/MM/yyyy")).toBe("22/12/2026");
  });

  it("still returns the fallback for missing or invalid dates", () => {
    expect(formatDateSafe(null, "HH:mm", "--:--")).toBe("--:--");
    expect(formatDateSafe("not a date", "HH:mm", "--:--")).toBe("--:--");
  });

  it("formatDateExact ignores the preference for exports", () => {
    expect(formatDateExact(afternoon, "dd/MM/yyyy HH:mm")).toBe("22/12/2026 13:43");
  });

  it("formatDateLong follows the preference", () => {
    expect(formatDateLong(afternoon, { withTime: true })).toBe("22nd December, 2026, 1:43 PM");
    useTimeFormatPreference.getState().setTimeFormat("24h");
    expect(formatDateLong(afternoon, { withTime: true })).toBe("22nd December, 2026, 13:43");
  });
});

describe("LiveClock seconds", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 22, 16, 54, 24));
  });

  it("shows ticking seconds by default", () => {
    render(<LiveClock />);
    expect(screen.getByText("04:54:24 PM")).toBeTruthy();
    act(() => vi.advanceTimersByTime(1_000));
    expect(screen.getByText("04:54:25 PM")).toBeTruthy();
  });

  it("hides seconds when the preference is off", () => {
    render(<LiveClock />);
    act(() => useTimeFormatPreference.getState().setShowClockSeconds(false));
    expect(screen.getByText("04:54 PM")).toBeTruthy();
  });

  it("switches to 24-hour when chosen", () => {
    render(<LiveClock />);
    act(() => useTimeFormatPreference.getState().setTimeFormat("24h"));
    expect(screen.getByText("16:54:24")).toBeTruthy();
  });
});

describe("TimeFormatCard", () => {
  it("starts on 12-hour with seconds on", () => {
    render(<TimeFormatCard />);
    expect(screen.getByRole("radio", { name: "12-hour" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("switch", { name: /show seconds/i }).getAttribute("aria-checked")).toBe("true");
  });

  it("persists the chosen format and seconds toggle on this device", () => {
    render(<TimeFormatCard />);
    fireEvent.click(screen.getByRole("radio", { name: "24-hour" }));
    fireEvent.click(screen.getByRole("switch", { name: /show seconds/i }));

    expect(screen.getByRole("radio", { name: "24-hour" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("switch", { name: /show seconds/i }).getAttribute("aria-checked")).toBe("false");
    expect(storedPreference()).toEqual({ timeFormat: "24h", showClockSeconds: false });
  });
});
