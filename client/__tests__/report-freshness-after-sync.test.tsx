import { describe, it, expect, vi, beforeEach } from "vitest";
import { useTimeFormatPreference } from "@/lib/store/use-time-format-preference";
import { act, renderHook } from "@testing-library/react";
import { APP_EVENTS, emitAppEvent } from "@/lib/events";
import { clearLastSyncTime, setLastSyncTime } from "@/lib/storage-keys";

vi.mock("@/lib/hooks/use-sync-indicator-state", () => ({ useSyncQueueCount: () => 0 }));

import { useReportFreshness } from "@/lib/hooks/use-report-freshness";

describe("useReportFreshness", () => {
  beforeEach(() => {
    clearLastSyncTime();
    useTimeFormatPreference.getState().setTimeFormat("24h");
  });

  it("moves to the newer sync time once a sync completes", () => {
    setLastSyncTime(new Date(2026, 11, 15, 9, 0).toISOString());
    const { result } = renderHook(() => useReportFreshness());
    expect(result.current?.text).toBe("Data as of the 15/12/2026 09:00 sync.");

    act(() => {
      setLastSyncTime(new Date(2026, 11, 15, 10, 30).toISOString());
      emitAppEvent(APP_EVENTS.syncCompleted, { updatedTables: [] });
    });
    expect(result.current?.text).toBe("Data as of the 15/12/2026 10:30 sync.");
  });
});
