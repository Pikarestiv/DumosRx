import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// jsdom doesn't implement matchMedia; components/ui/tooltip.tsx's touch detection needs it to exist to mount at all.
// Rationale: docs/CLIENT_COMMENTS.md#line-__tests__-sync-indicator-instant-sync-test-ts-L7
if (!window.matchMedia) {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

const mockSync = vi.fn(() => Promise.resolve({ success: true, pushed: 0, pulled: 0 }));

vi.mock("@tanstack/react-query", () => ({
  useQuery: (o: { queryKey: unknown[] }) => ({ data: o.queryKey[0] === "syncSummary" ? { visible: 0, queued: 0, failures: [], lastReceivedAt: null } : 0, refetch: () => {} }),
}));

vi.mock("@/lib/db/queries/setup", () => ({
  getSyncQueueCount: vi.fn(() => Promise.resolve(0)),
}));

const hasPendingNonCrashFeedbackMock = vi.fn(() => Promise.resolve(false));
vi.mock("@/lib/db/crash-report-sync", () => ({
  CRASH_REPORT_TABLE: "feedback",
  hasPendingNonCrashFeedback: () => hasPendingNonCrashFeedbackMock(),
}));

vi.mock("@/lib/db/sync-engine", () => ({
  sync: mockSync,
  isSyncing: () => false,
}));

let registeredListener: ((tables: string[]) => void) | null = null;
const listenerSet = new Set<(tables: string[]) => void>();
const unsubscribeSpy = vi.fn();
vi.mock("@/lib/db/core", () => ({
  addSyncQueueChangeListener: vi.fn((fn: (tables: string[]) => void) => {
    listenerSet.add(fn);
    registeredListener = (tables: string[]) => listenerSet.forEach((listener) => listener(tables));
    return () => {
      listenerSet.delete(fn);
      unsubscribeSpy();
      if (listenerSet.size === 0) registeredListener = null;
    };
  }),
}));

vi.mock("@/components/dashboard/auth-modal", () => ({
  AuthModal: () => null,
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/lib/query-keys", () => ({
  queryKeys: { sync: { queueCount: () => ({ queryKey: ["syncQueueCount"] }), summary: () => ({ queryKey: ["syncSummary"] }) } },
}));

// SyncIndicator reads isImpersonating from the auth context (sync is disabled wholesale during an impersonated session); t…
// Rationale: docs/CLIENT_COMMENTS.md#line-__tests__-sync-indicator-instant-sync-test-ts-L68
vi.mock("@/lib/context/auth-context", () => ({
  useAuth: () => ({ isImpersonating: false }),
}));

vi.mock("@/lib/db/DatabaseProvider", () => ({
  useDatabase: () => ({ isReadOnlyTab: false }),
}));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let mockStoreProfile: any = null;
vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({ storeProfile: mockStoreProfile }),
}));

describe("SyncIndicator instant sync (auto_sync_interval === 0)", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    const { useSyncRunStore, INITIAL_SYNC_RUN_STATE } = await import("@/lib/hooks/use-sync-indicator-state");
    useSyncRunStore.setState(INITIAL_SYNC_RUN_STATE);
    vi.useFakeTimers();
    mockSync.mockClear();
    hasPendingNonCrashFeedbackMock.mockClear();
    hasPendingNonCrashFeedbackMock.mockResolvedValue(false);
    registeredListener = null;
    listenerSet.clear();
    unsubscribeSpy.mockClear();
    container = document.createElement("div");
    document.body.appendChild(container);
    localStorage.setItem("auth_token", "test-token");
  });

  afterEach(() => {
    act(() => root?.unmount());
    container.remove();
    localStorage.removeItem("auth_token");
    vi.useRealTimers();
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async function render(storeProfile: any) {
    mockStoreProfile = storeProfile;
    const { SyncIndicator } = await import(
      "@/components/dashboard/sync-indicator"
    );
    const { AutoSyncDaemon } = await import("@/components/dashboard/auto-sync-daemon");
    root = createRoot(container);
    await act(() => {
      root.render([React.createElement(AutoSyncDaemon, { key: "daemon" }), React.createElement(SyncIndicator, { key: "indicator", collapsed: false })]);
    });
  }

  it("subscribes to sync-queue-change notifications instead of polling, when interval is 0", async () => {
    await render({ auto_sync_enabled: 1, auto_sync_interval: 0 });
    expect(registeredListener).not.toBeNull();
  });

  it("debounces bursts of changes into a single sync call, instead of syncing once per change", async () => {
    await render({ auto_sync_enabled: 1, auto_sync_interval: 0 });

    await act(() => {
      registeredListener?.(["products"]);
      registeredListener?.(["sales"]);
      registeredListener?.(["products"]);
    });

    await act(async () => {
      vi.advanceTimersByTime(2000);
      await Promise.resolve();
    });

    expect(mockSync).toHaveBeenCalledTimes(1);
  });

  it("does not trigger a sync for an audit_logs-only change (a PIN login/logout)", async () => {
    await render({ auto_sync_enabled: 1, auto_sync_interval: 0 });

    await act(() => {
      registeredListener?.(["audit_logs"]);
    });
    await act(async () => {
      vi.advanceTimersByTime(2000);
      await Promise.resolve();
    });

    expect(mockSync).not.toHaveBeenCalled();
  });

  it("still triggers when audit_logs changes alongside a real business-data table (e.g. a sale)", async () => {
    await render({ auto_sync_enabled: 1, auto_sync_interval: 0 });

    await act(() => {
      registeredListener?.(["sales", "audit_logs"]);
    });
    await act(async () => {
      vi.advanceTimersByTime(2000);
      await Promise.resolve();
    });

    expect(mockSync).toHaveBeenCalledTimes(1);
  });

  it("does not trigger a sync for a feedback-only change that is just a background crash report", async () => {
    hasPendingNonCrashFeedbackMock.mockResolvedValue(false);
    await render({ auto_sync_enabled: 1, auto_sync_interval: 0 });

    await act(async () => {
      registeredListener?.(["feedback"]);
      await Promise.resolve();
    });
    await act(async () => {
      vi.advanceTimersByTime(2000);
      await Promise.resolve();
    });

    expect(mockSync).not.toHaveBeenCalled();
  });

  it("triggers for a feedback-only change the user deliberately submitted", async () => {
    hasPendingNonCrashFeedbackMock.mockResolvedValue(true);
    await render({ auto_sync_enabled: 1, auto_sync_interval: 0 });

    await act(async () => {
      registeredListener?.(["feedback"]);
      await Promise.resolve();
    });
    await act(async () => {
      vi.advanceTimersByTime(2000);
      await Promise.resolve();
    });

    expect(mockSync).toHaveBeenCalledTimes(1);
  });

  it("still triggers when a crash report lands alongside a real change (e.g. a sale)", async () => {
    hasPendingNonCrashFeedbackMock.mockResolvedValue(false);
    await render({ auto_sync_enabled: 1, auto_sync_interval: 0 });

    await act(async () => {
      registeredListener?.(["sales", "feedback"]);
      await Promise.resolve();
    });
    await act(async () => {
      vi.advanceTimersByTime(2000);
      await Promise.resolve();
    });

    expect(mockSync).toHaveBeenCalledTimes(1);
    expect(hasPendingNonCrashFeedbackMock).not.toHaveBeenCalled();
  });

  it("does not trigger for a crash report batched with audit_logs telemetry", async () => {
    hasPendingNonCrashFeedbackMock.mockResolvedValue(false);
    await render({ auto_sync_enabled: 1, auto_sync_interval: 0 });

    await act(async () => {
      registeredListener?.(["feedback", "audit_logs"]);
      await Promise.resolve();
    });
    await act(async () => {
      vi.advanceTimersByTime(2000);
      await Promise.resolve();
    });

    expect(mockSync).not.toHaveBeenCalled();
  });

  it("switches cleanly from instant to interval-based sync when the interval changes from 0 to a positive number", async () => {
    await render({ auto_sync_enabled: 1, auto_sync_interval: 0 });
    expect(registeredListener).not.toBeNull();

    const { SyncIndicator } = await import(
      "@/components/dashboard/sync-indicator"
    );
    const { AutoSyncDaemon } = await import("@/components/dashboard/auto-sync-daemon");
    mockStoreProfile = { auto_sync_enabled: 1, auto_sync_interval: 10 };
    await act(() => {
      root.render([React.createElement(AutoSyncDaemon, { key: "daemon" }), React.createElement(SyncIndicator, { key: "indicator", collapsed: false })]);
    });

    // Old instant-mode listener torn down when switching modes.
    expect(unsubscribeSpy).toHaveBeenCalled();

    mockSync.mockClear();

    await act(async () => {
      vi.advanceTimersByTime(10 * 60 * 1000);
      await Promise.resolve();
    });
    // Fires via the interval timer now, not the (torn-down) instant listener.
    expect(mockSync).toHaveBeenCalledTimes(1);
  });
});
