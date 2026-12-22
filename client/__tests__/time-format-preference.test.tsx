import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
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

  it("formatDateLong zero-pads the hour like formatDateSafe in 12-hour mode", () => {
    expect(formatDateLong(afternoon, { withTime: true })).toBe("22nd December, 2026, 01:43 PM");
    expect(formatDateLong(new Date(2026, 11, 22, 0, 5), { withTime: true })).toBe("22nd December, 2026, 12:05 AM");
  });

  it("formatDateLong uses 24-hour time when chosen", () => {
    useTimeFormatPreference.getState().setTimeFormat("24h");
    expect(formatDateLong(afternoon, { withTime: true })).toBe("22nd December, 2026, 13:43");
    expect(formatDateLong(new Date(2026, 11, 22, 0, 5), { withTime: true })).toBe("22nd December, 2026, 00:05");
  });

  it("leaves text inside quoted literals alone", () => {
    expect(formatDateSafe(afternoon, "'HH:mm' HH:mm")).toBe("HH:mm 01:43 PM");
    expect(formatDateSafe(afternoon, "'it''s' HH:mm")).toBe("it's 01:43 PM");
  });

  it("keeps milliseconds before the meridiem", () => {
    expect(formatDateSafe(new Date(2026, 11, 22, 13, 43, 7, 250), "HH:mm:ss.SSS")).toBe("01:43:07.250 PM");
  });

  it("deliberately leaves a lone HH hour without minutes on 24-hour", () => {
    expect(formatDateSafe(afternoon, "HH'h'")).toBe("13h");
  });
});

describe("persisted time format preference", () => {
  const writeStored = (state: unknown, version = 1) =>
    localStorage.setItem(STORAGE_KEYS.timeFormatPreference, JSON.stringify({ state, version }));

  it("falls back to defaults for an unknown format and non-boolean seconds, including the string \"false\"", async () => {
    useTimeFormatPreference.setState({ timeFormat: "24h", showClockSeconds: false });
    writeStored({ timeFormat: "36h", showClockSeconds: "false" });
    await useTimeFormatPreference.persist.rehydrate();
    expect(useTimeFormatPreference.getState().timeFormat).toBe("12h");
    expect(useTimeFormatPreference.getState().showClockSeconds).toBe(true);
  });

  it("keeps a valid choice saved before the store was versioned", async () => {
    writeStored({ timeFormat: "24h", showClockSeconds: false }, 0);
    await useTimeFormatPreference.persist.rehydrate();
    expect(useTimeFormatPreference.getState().timeFormat).toBe("24h");
    expect(useTimeFormatPreference.getState().showClockSeconds).toBe(false);
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.timeFormatPreference) ?? "{}").version).toBe(1);
  });

  it("picks up a change made in another tab", async () => {
    writeStored({ timeFormat: "24h", showClockSeconds: false });
    window.dispatchEvent(new StorageEvent("storage", { key: STORAGE_KEYS.timeFormatPreference }));
    await waitFor(() => expect(useTimeFormatPreference.getState().timeFormat).toBe("24h"));
    expect(useTimeFormatPreference.getState().showClockSeconds).toBe(false);
  });

  it("ignores storage events for other keys", async () => {
    writeStored({ timeFormat: "24h", showClockSeconds: false });
    window.dispatchEvent(new StorageEvent("storage", { key: STORAGE_KEYS.sidebarCollapsed }));
    await Promise.resolve();
    expect(useTimeFormatPreference.getState().timeFormat).toBe("12h");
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
    act(() => { vi.advanceTimersByTime(1_000); });
    expect(screen.getByText("04:54:25 PM")).toBeTruthy();
  });

  it("hides seconds when the preference is off and still turns the minute on time", () => {
    render(<LiveClock />);
    act(() => useTimeFormatPreference.getState().setShowClockSeconds(false));
    expect(screen.getByText("04:54 PM")).toBeTruthy();
    act(() => { vi.advanceTimersByTime(35_999); });
    expect(screen.getByText("04:54 PM")).toBeTruthy();
    act(() => { vi.advanceTimersByTime(1); });
    expect(screen.getByText("04:55 PM")).toBeTruthy();
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(screen.getByText("04:56 PM")).toBeTruthy();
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
