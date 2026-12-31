import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useLocalDay } from "@/lib/hooks/use-local-day";

describe("useLocalDay", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 29, 23, 59, 0));
  });

  afterEach(() => vi.useRealTimers());

  it("moves to the new local day at midnight and renders only then", () => {
    let renders = 0;
    const { result } = renderHook(() => {
      renders += 1;
      return useLocalDay();
    });
    expect(result.current).toBe("2026-12-29");
    const settled = renders;
    act(() => {
      vi.advanceTimersByTime(59_000);
    });
    expect(result.current).toBe("2026-12-29");
    expect(renders).toBe(settled);
    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    expect(result.current).toBe("2026-12-30");
    expect(renders).toBe(settled + 1);
    act(() => {
      vi.advanceTimersByTime(23 * 60 * 60 * 1000);
    });
    expect(renders).toBe(settled + 1);
  });

  it("catches up when the tab comes back after the device slept through midnight", () => {
    const { result } = renderHook(() => useLocalDay());
    vi.setSystemTime(new Date(2026, 11, 31, 8, 0, 0));
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(result.current).toBe("2026-12-31");
  });
});
