import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// jsdom doesn't implement matchMedia; components/ui/tooltip.tsx's touch detection needs it to exist to mount at all.
// Rationale: docs/CLIENT_COMMENTS.md#line-__tests__-sync-indicator-impersonation-disabled-test-tsx-L7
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

vi.mock("@/lib/db/sync-engine", () => ({
  sync: mockSync,
  isSyncing: () => false,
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

vi.mock("@/components/dashboard/auth-modal", () => ({
  AuthModal: () => null,
}));

const toastInfo = vi.fn();
vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: toastInfo },
}));

vi.mock("@/lib/query-keys", () => ({
  queryKeys: { sync: { queueCount: () => ({ queryKey: ["syncQueueCount"] }), summary: () => ({ queryKey: ["syncSummary"] }) } },
}));

vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({ storeProfile: { auto_sync_enabled: 1, auto_sync_interval: 0 } }),
}));

let mockIsImpersonating = false;
vi.mock("@/lib/context/auth-context", () => ({
  useAuth: () => ({ isImpersonating: mockIsImpersonating }),
}));

vi.mock("@/lib/db/DatabaseProvider", () => ({
  useDatabase: () => ({ isReadOnlyTab: false }),
}));

// Companion to sync-blocked-during-impersonation.test.ts:
// Rationale: docs/CLIENT_COMMENTS.md#block-__tests__-sync-indicator-impersonation-disabled-test-tsx-L74
describe("SyncIndicator during an impersonated session", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    const { useSyncRunStore, INITIAL_SYNC_RUN_STATE } = await import("@/lib/hooks/use-sync-indicator-state");
    useSyncRunStore.setState(INITIAL_SYNC_RUN_STATE);
    vi.useFakeTimers();
    mockSync.mockClear();
    toastInfo.mockClear();
    registeredListener = null;
    listenerSet.clear();
    container = document.createElement("div");
    document.body.appendChild(container);
    localStorage.setItem("auth_token", "test-token");
  });

  afterEach(() => {
    act(() => root?.unmount());
    container.remove();
    localStorage.clear();
    vi.useRealTimers();
  });

  async function render(isImpersonating: boolean) {
    mockIsImpersonating = isImpersonating;
    const { SyncIndicator } = await import(
      "@/components/dashboard/sync-indicator"
    );
    const { AutoSyncDaemon } = await import("@/components/dashboard/auto-sync-daemon");
    root = createRoot(container);
    await act(() => {
      root.render([React.createElement(AutoSyncDaemon, { key: "daemon" }), React.createElement(SyncIndicator, { key: "indicator", collapsed: false })]);
    });
  }

  it("reports sync as disabled instead of showing a normal cloud status", async () => {
    await render(true);
    expect(container.textContent).toContain("Sync off");
  });

  it("marks the Sync now pill as disabled", async () => {
    await render(true);
    const button = container.querySelector<HTMLButtonElement>(
      '[data-testid="sync-now-button"]',
    );
    expect(button).not.toBeNull();
    expect(button?.getAttribute("aria-disabled")).toBe("true");
  });

  it("never installs the auto-sync daemon, so no background sync can fire", async () => {
    await render(true);

    // The indicator does subscribe to sync-queue changes to keep its pending COUNT fresh (that replaced a 5s poll against main…
    // Rationale: docs/CLIENT_COMMENTS.md#line-__tests__-sync-indicator-impersonation-disabled-test-tsx-L129
    await act(async () => {
      registeredListener?.(["sales"]);
      vi.advanceTimersByTime(60 * 60 * 1000);
      await Promise.resolve();
    });
    expect(mockSync).not.toHaveBeenCalled();
  });

  it("explains itself (toast) rather than silently ignoring a click on the card", async () => {
    await render(true);
    const card = container.querySelector("#tour-sync-indicator") as HTMLElement;
    await act(() => {
      card.click();
    });
    expect(mockSync).not.toHaveBeenCalled();
    expect(toastInfo).toHaveBeenCalled();
  });

  it("leaves a normal (non-impersonated) session fully syncing — no regression", async () => {
    await render(false);
    expect(container.textContent).not.toContain("Sync off");

    const button = container.querySelector<HTMLButtonElement>(
      '[data-testid="sync-now-button"]',
    );
    expect(button?.getAttribute("aria-disabled")).toBeNull();

    expect(registeredListener).not.toBeNull();
    await act(() => {
      registeredListener?.(["products"]);
    });
    await act(async () => {
      vi.advanceTimersByTime(2000);
      await Promise.resolve();
    });
    expect(mockSync).toHaveBeenCalledTimes(1);
  });
});
