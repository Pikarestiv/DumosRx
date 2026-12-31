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
  error: undefined as string | undefined,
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

vi.mock("@/lib/db/core", () => ({
  addSyncQueueChangeListener: vi.fn(() => () => {}),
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

// A-273. The expected-noise list widened to cover genuine network failures so they stop filling Sentry and the `feedback`…
// Rationale: docs/CLIENT_COMMENTS.md#block-__tests__-sync-indicator-surfaces-unreachable-server-test-ts-L75
describe("SyncIndicator surfaces an unreachable server", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    const { useSyncRunStore, INITIAL_SYNC_RUN_STATE } = await import("@/lib/hooks/use-sync-indicator-state");
    useSyncRunStore.setState(INITIAL_SYNC_RUN_STATE);
    vi.useFakeTimers();
    mockSync.mockReset();
    container = document.createElement("div");
    document.body.appendChild(container);
    localStorage.setItem("auth_token", "test-token");
  });

  afterEach(() => {
    act(() => root?.unmount());
    container.remove();
    localStorage.removeItem("auth_token");
    localStorage.removeItem("dumos_last_sync_outcome");
    vi.useRealTimers();
  });

  async function renderAndAutoSync(error: string) {
    mockSync.mockResolvedValue({
      success: false,
      pushed: 0,
      pulled: 0,
      error,
    });
    mockStoreProfile = { auto_sync_enabled: 1, auto_sync_interval: 10 };
    const { SyncIndicator } = await import(
      "@/components/dashboard/sync-indicator"
    );
    const { AutoSyncDaemon } = await import("@/components/dashboard/auto-sync-daemon");
    root = createRoot(container);
    await act(() => {
      root.render([React.createElement(AutoSyncDaemon, { key: "daemon" }), React.createElement(SyncIndicator, { key: "indicator", collapsed: false })]);
    });
    await act(async () => {
      vi.advanceTimersByTime(10 * 60 * 1000);
      await Promise.resolve();
    });
    return container.textContent ?? "";
  }

  it("shows the failure when the server cannot be reached", async () => {
    const text = await renderAndAutoSync("Failed to fetch");

    expect(mockSync).toHaveBeenCalledTimes(1);
    expect(text).toContain("Can't reach cloud");
  });

  it("shows Sync off, not Can't reach cloud, when a manual sync is refused because the plan has no cloud sync", async () => {
    const error = "Cloud sync is disabled on your current plan. Please upgrade to a premium plan to backup your data.";
    mockSync.mockImplementation(() => {
      localStorage.setItem("dumos_last_sync_outcome", JSON.stringify({ at: "2026-12-23T19:00:00.000Z", success: false, pushed: 0, pulled: 0, reason: "sync_disabled" }));
      return Promise.resolve({ success: false, pushed: 0, pulled: 0, error });
    });
    mockStoreProfile = { auto_sync_enabled: 0, auto_sync_interval: 0 };
    const { SyncIndicator } = await import("@/components/dashboard/sync-indicator");
    const { AutoSyncDaemon } = await import("@/components/dashboard/auto-sync-daemon");
    root = createRoot(container);
    await act(() => {
      root.render([React.createElement(AutoSyncDaemon, { key: "daemon" }), React.createElement(SyncIndicator, { key: "indicator", collapsed: false })]);
    });
    await act(async () => {
      (container.querySelector("[data-testid='sync-now-button']") as HTMLButtonElement | null)?.click();
      await Promise.resolve();
    });

    expect(mockSync).toHaveBeenCalledWith(true);
    expect(container.textContent).toContain("Sync off");
    expect(container.textContent).not.toContain("Can't reach cloud");
  });

  it("still stays quiet for a plan restriction, which is the server telling it to wait", async () => {
    const text = await renderAndAutoSync(
      "Sync limit reached. Your current plan synchronizes once every 30 minutes.",
    );

    expect(mockSync).toHaveBeenCalledTimes(1);
    expect(text).not.toContain("Can't reach cloud");
  });
});
