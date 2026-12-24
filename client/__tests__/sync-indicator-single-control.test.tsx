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

let releaseSync: (() => void) | null = null;
const mockSync = vi.fn(
  () =>
    new Promise<{ success: boolean }>((resolve) => {
      releaseSync = () => resolve({ success: true });
    }),
);

let mockPendingCount = 0;
vi.mock("@tanstack/react-query", () => ({
  useQuery: (o: { queryKey: unknown[] }) => ({ data: o.queryKey[0] === "syncSummary" ? { visible: mockPendingCount, queued: mockPendingCount, failures: [], lastReceivedAt: null } : mockPendingCount, refetch: () => {} }),
}));

vi.mock("@/lib/db/queries/setup", () => ({
  getSyncQueueCount: vi.fn(() => Promise.resolve(mockPendingCount)),
}));

vi.mock("@/lib/db/sync-engine", () => ({
  sync: mockSync,
  isSyncing: () => false,
  SYNC_IN_PROGRESS_ERROR: "Sync already in progress",
}));

vi.mock("@/lib/db/core", () => ({
  addSyncQueueChangeListener: vi.fn(() => () => {}),
}));

vi.mock("@/components/dashboard/auth-modal", () => ({
  AuthModal: () => null,
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock("@/lib/query-keys", () => ({
  queryKeys: { sync: { queueCount: () => ({ queryKey: ["syncQueueCount"] }), summary: () => ({ queryKey: ["syncSummary"] }) } },
}));

vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({ storeProfile: { auto_sync_enabled: 0, auto_sync_interval: 15 } }),
}));

let mockRole = "store_owner";
vi.mock("@/lib/context/auth-context", () => ({
  useAuth: () => ({ isImpersonating: false, user: { id: "u1", role: mockRole }, permissionGroup: null }),
}));

vi.mock("@/lib/db/DatabaseProvider", () => ({
  useDatabase: () => ({ isReadOnlyTab: false }),
}));

describe("SyncIndicator as one Sync now control", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    mockSync.mockClear();
    releaseSync = null;
    mockPendingCount = 5;
    mockRole = "store_owner";
    container = document.createElement("div");
    document.body.appendChild(container);
    localStorage.setItem("auth_token", "test-token");
  });

  afterEach(async () => {
    await act(async () => {
      releaseSync?.();
      await Promise.resolve();
    });
    act(() => root?.unmount());
    container.remove();
    localStorage.clear();
    vi.useRealTimers();
  });

  async function render(collapsed = false) {
    const { SyncIndicator } = await import("@/components/dashboard/sync-indicator");
    root = createRoot(container);
    await act(() => {
      root.render(React.createElement(SyncIndicator, { collapsed }));
    });
  }

  const pill = () => container.querySelector("#tour-sync-indicator") as HTMLButtonElement;
  const infoButton = () => container.querySelector('[aria-label="Sync details"]') as HTMLButtonElement;
  const detailsLink = () =>
    Array.from(document.querySelectorAll("a")).find((a) => a.textContent === "Open Data & sync") ?? null;

  async function openDetails() {
    await act(async () => {
      infoButton().click();
      await Promise.resolve();
    });
  }

  it("is a single pill button with a separate Info hint, never a button nested inside it", async () => {
    await render();

    expect(pill().tagName).toBe("BUTTON");
    expect(pill().querySelectorAll("button")).toHaveLength(0);
    expect(infoButton().querySelector(".lucide-info")).not.toBeNull();
    expect(pill().textContent).toContain("5 waiting");
  });

  it("starts a manual sync when the pill itself is clicked", async () => {
    await render();

    await act(async () => {
      pill().click();
      await Promise.resolve();
    });

    expect(mockSync).toHaveBeenCalledTimes(1);
    expect(mockSync.mock.calls[0]).toEqual([true]);
  });

  it("spins the left icon, reports busy and ignores further clicks while syncing", async () => {
    await render();

    await act(async () => {
      pill().click();
      await Promise.resolve();
    });

    expect(pill().getAttribute("aria-busy")).toBe("true");
    expect(pill().getAttribute("aria-disabled")).toBe("true");
    expect(pill().textContent).toContain("Syncing 5");
    const spinner = pill().querySelector(".lucide-refresh-cw");
    expect(spinner?.getAttribute("class")).toContain("motion-safe:animate-spin");
    expect(spinner?.getAttribute("class")?.split(" ")).not.toContain("animate-spin");

    await act(async () => {
      pill().click();
      await Promise.resolve();
    });
    expect(mockSync).toHaveBeenCalledTimes(1);

    await act(async () => {
      releaseSync?.();
      await Promise.resolve();
    });
    expect(pill().getAttribute("aria-busy")).toBe("false");
    expect(pill().querySelector(".lucide-refresh-cw")).toBeNull();
  });

  it("keeps the collapsed rail to the status icon, still named for assistive tech", async () => {
    await render(true);

    expect(pill().getAttribute("aria-label")).toBe("5 waiting. Sync now");
    expect(infoButton().tabIndex).toBe(-1);
  });

  it("shows an Open Data & sync link in the details, which navigates there without starting a sync", async () => {
    await render();
    await openDetails();

    const link = detailsLink();
    expect(link?.getAttribute("href")).toBe("/settings/data-sync");
    expect(document.body.textContent).toContain("Tap or click the pill to sync now.");

    await act(async () => {
      link?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
      await Promise.resolve();
    });
    expect(mockSync).not.toHaveBeenCalled();
  });

  it("opens the same details after hovering the pill for the 1000ms delay", async () => {
    vi.useFakeTimers();
    await render();
    const wrapper = pill().parentElement as HTMLElement;

    act(() => {
      wrapper.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
      wrapper.dispatchEvent(new PointerEvent("pointerenter", { bubbles: false }));
      vi.advanceTimersByTime(999);
    });
    expect(detailsLink()).toBeNull();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(detailsLink()).not.toBeNull();
  });

  it("tells staff without Data & sync access who to ask instead of linking there", async () => {
    mockRole = "cashier";
    await render();
    await openDetails();

    expect(detailsLink()).toBeNull();
    expect(document.body.textContent).toContain("Ask the owner or a manager to open");
  });
});
