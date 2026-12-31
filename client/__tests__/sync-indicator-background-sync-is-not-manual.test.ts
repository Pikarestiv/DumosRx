import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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

const mockSync = vi.fn((_isManual?: boolean) => Promise.resolve({
  success: true,
  pushed: 0,
  pulled: 0,
}));

vi.mock("@tanstack/react-query", () => ({
  useQuery: (o: { queryKey: unknown[] }) => ({ data: o.queryKey[0] === "syncSummary" ? { visible: 0, queued: 0, failures: [], lastReceivedAt: null } : 0, refetch: () => {} }),
}));

vi.mock("@/lib/db/queries/setup", () => ({
  getSyncQueueCount: vi.fn(() => Promise.resolve(0)),
}));

vi.mock("@/lib/db/sync-engine", () => ({
  sync: mockSync,
  isSyncing: () => false,
  SYNC_IN_PROGRESS_ERROR: "Sync already in progress",
}));

let registeredListener: ((tables: string[]) => void) | null = null;
const listenerSet = new Set<(tables: string[]) => void>();
vi.mock("@/lib/db/core", () => ({
  addSyncQueueChangeListener: vi.fn((fn: (tables: string[]) => void) => {
    listenerSet.add(fn);
    registeredListener = (tables: string[]) => listenerSet.forEach((listener) => listener(tables));
    return () => {
      listenerSet.delete(fn);
      if (listenerSet.size === 0) registeredListener = null;
    };
  }),
}));

vi.mock("@/components/dashboard/auth-modal", () => ({ AuthModal: () => null }));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock("@/lib/query-keys", () => ({
  queryKeys: { sync: { queueCount: () => ({ queryKey: ["syncQueueCount"] }), summary: () => ({ queryKey: ["syncSummary"] }) } },
}));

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

// The background auto-sync daemon used to call the very same handler the "Sync Now" button does, so every automatic sync w…
// Rationale: docs/CLIENT_COMMENTS.md#block-__tests__-sync-indicator-background-sync-is-not-manual-test-ts-L74
describe("SyncIndicator background sync is not flagged manual", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    const { useSyncRunStore, INITIAL_SYNC_RUN_STATE } = await import("@/lib/hooks/use-sync-indicator-state");
    useSyncRunStore.setState(INITIAL_SYNC_RUN_STATE);
    vi.useFakeTimers();
    mockSync.mockClear();
    registeredListener = null;
    listenerSet.clear();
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

  it("the instant-mode (interval 0) daemon syncs with manual = false", async () => {
    await render({ auto_sync_enabled: 1, auto_sync_interval: 0 });

    await act(() => {
      registeredListener?.(["products"]);
    });
    await act(async () => {
      vi.advanceTimersByTime(2000);
      await Promise.resolve();
    });

    expect(mockSync).toHaveBeenCalledTimes(1);
    expect(mockSync.mock.calls[0][0]).toBe(false);
  });

  it("the polling daemon syncs with manual = false", async () => {
    await render({ auto_sync_enabled: 1, auto_sync_interval: 10 });

    await act(async () => {
      vi.advanceTimersByTime(10 * 60 * 1000);
      await Promise.resolve();
    });

    expect(mockSync).toHaveBeenCalledTimes(1);
    expect(mockSync.mock.calls[0][0]).toBe(false);
  });

  it("the Sync Now button still syncs with manual = true", async () => {
    await render({ auto_sync_enabled: 1, auto_sync_interval: 10 });

    const button = container.querySelector<HTMLButtonElement>(
      '[data-testid="sync-now-button"]',
    );
    expect(button).not.toBeNull();

    await act(async () => {
      button?.click();
      await Promise.resolve();
    });

    expect(mockSync).toHaveBeenCalledTimes(1);
    expect(mockSync.mock.calls[0][0]).toBe(true);
  });
});
