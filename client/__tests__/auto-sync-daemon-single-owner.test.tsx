import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { act, render, type RenderResult } from "@testing-library/react";
import type { ReactNode } from "react";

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

const INTERVAL_MINUTES = 10;
const INTERVAL_MS = INTERVAL_MINUTES * 60 * 1000;

const mockSync = vi.fn((_isManual?: boolean) => Promise.resolve({ success: true, pushed: 0, pulled: 0 }));
let pathname = "/dashboard";
let phone = false;

vi.mock("@/lib/db/sync-engine", () => ({
  sync: (isManual?: boolean) => mockSync(isManual),
  isSyncing: () => false,
  SYNC_IN_PROGRESS_ERROR: "Sync already in progress",
}));

vi.mock("@tanstack/react-query", () => ({
  useQuery: (o: { queryKey: unknown[] }) => ({
    data: o.queryKey[0] === "syncSummary" ? { visible: 0, queued: 0, failures: [], lastReceivedAt: null } : 0,
    refetch: () => {},
  }),
}));

vi.mock("@/lib/query-keys", () => ({
  queryKeys: { sync: { queueCount: () => ({ queryKey: ["syncQueueCount"] }), summary: () => ({ queryKey: ["syncSummary"] }) } },
}));

vi.mock("@/lib/query-client", () => ({ queryClient: { invalidateQueries: () => Promise.resolve() } }));
vi.mock("@/lib/db/queries/auth", () => ({ getUserAutoLockDuration: () => Promise.resolve(null) }));
vi.mock("@/lib/db/queries/setup", () => ({ getSyncQueueCount: () => Promise.resolve(0) }));
vi.mock("@/lib/db/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db/core")>()),
  addSyncQueueChangeListener: () => () => {},
}));
vi.mock("@/components/dashboard/auth-modal", () => ({ AuthModal: () => null }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

vi.mock("next/navigation", () => ({
  usePathname: () => pathname,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
}));

vi.mock("@/lib/context/auth-context", () => ({
  useAuth: () => ({ user: { id: "u1", store_id: "s1" }, isImpersonating: false }),
}));

vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({
    storeProfile: { id: "s1", auto_sync_enabled: 1, auto_sync_interval: INTERVAL_MINUTES },
    switchStore: vi.fn(),
  }),
}));

vi.mock("@/lib/db/DatabaseProvider", () => ({ useDatabase: () => ({ isReadOnlyTab: false }) }));
vi.mock("@/lib/hooks/use-permissions", () => ({ useHasPermission: () => true }));
vi.mock("@/lib/hooks/use-online-order-alerts", () => ({ useOnlineOrderAlerts: () => {} }));
vi.mock("@/lib/hooks/use-post-restore-cloud-link-notice", () => ({ usePostRestoreCloudLinkNotice: () => {} }));
vi.mock("@/lib/utils/tour-eligibility", () => ({ isTourEligible: () => false }));

const nothing = () => null;
vi.mock("@/components/feedback/feedback-form", () => ({ FeedbackForm: nothing }));
vi.mock("@/components/pos/online-orders-modal", () => ({ OnlineOrdersModal: nothing }));
vi.mock("@/components/assistant/gated-assistant-panel", () => ({ GatedAssistantPanel: nothing }));
vi.mock("@/components/dashboard/broadcast-banner", () => ({ BroadcastBanner: nothing }));
vi.mock("@/components/dashboard/impersonation-banner", () => ({ ImpersonationBanner: nothing }));
vi.mock("@/components/dashboard/unsaved-edits-guard", () => ({ UnsavedEditsGuard: nothing }));
vi.mock("@/components/dashboard/dashboard-lock-overlay", () => ({ DashboardLockOverlay: nothing }));
vi.mock("@/components/dashboard/scroll-end-spacer", () => ({ ScrollEndSpacer: nothing }));

// The real shells are large; each stand-in mounts the same SyncIndicator call its shell makes.
vi.mock("@/components/dashboard/dashboard-sidebar", async () => {
  const { SyncIndicator } = await import("@/components/dashboard/sync-indicator");
  return { DashboardSidebar: ({ collapsed }: { collapsed: boolean }) => <SyncIndicator collapsed={collapsed} /> };
});
vi.mock("@/components/dashboard/dashboard-header", async () => {
  const { SyncIndicator } = await import("@/components/dashboard/sync-indicator");
  return { DashboardHeader: () => (phone ? <SyncIndicator collapsed={false} isMobileHeader={true} /> : null) };
});
vi.mock("@/components/dashboard/mobile-bottom-nav", async () => {
  const { SyncIndicator } = await import("@/components/dashboard/sync-indicator");
  return { MobileBottomNav: () => (phone ? <SyncIndicator collapsed={false} /> : null) };
});

async function renderLayout(children: ReactNode = null): Promise<RenderResult> {
  const { DashboardLayout } = await import("@/components/dashboard/dashboard-layout");
  let result!: RenderResult;
  await act(() => {
    result = render(<DashboardLayout>{children}</DashboardLayout>);
  });
  return result;
}

async function advance(ms: number) {
  await act(async () => {
    vi.advanceTimersByTime(ms);
    await Promise.resolve();
  });
}

const backgroundSyncs = () => mockSync.mock.calls.filter(([isManual]) => isManual === false).length;

describe("auto-sync daemon is owned by the dashboard layout", () => {
  beforeAll(async () => {
    await import("@/components/dashboard/dashboard-layout");
  }, 30000);

  beforeEach(async () => {
    const { useSyncRunStore, INITIAL_SYNC_RUN_STATE } = await import("@/lib/hooks/use-sync-indicator-state");
    useSyncRunStore.setState(INITIAL_SYNC_RUN_STATE);
    vi.useFakeTimers();
    mockSync.mockClear();
    pathname = "/dashboard";
    phone = false;
    localStorage.setItem("auth_token", "test-token");
    localStorage.setItem("sidebar_collapsed", "false");
  });

  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
  });

  it("still auto-syncs on a page with no sidebar and no header (settings)", async () => {
    pathname = "/settings/general";
    await renderLayout();

    await advance(INTERVAL_MS);

    expect(backgroundSyncs()).toBe(1);
  });

  it("runs exactly one daemon with the sidebar open", async () => {
    await renderLayout();

    await advance(INTERVAL_MS);

    expect(backgroundSyncs()).toBe(1);
  });

  it("runs exactly one daemon with the sidebar collapsed", async () => {
    localStorage.setItem("sidebar_collapsed", "true");
    await renderLayout();

    await advance(INTERVAL_MS);

    expect(backgroundSyncs()).toBe(1);
  });

  it("runs exactly one daemon on a phone, where the header badge, More drawer and hidden sidebar all mount", async () => {
    phone = true;
    await renderLayout();

    await advance(INTERVAL_MS);

    expect(backgroundSyncs()).toBe(1);
  });

  it("runs exactly one daemon on the POS, next to the POS header badge", async () => {
    pathname = "/pos";
    const { SyncIndicator } = await import("@/components/dashboard/sync-indicator");
    await renderLayout(<SyncIndicator variant="badge" />);

    await advance(INTERVAL_MS);

    expect(backgroundSyncs()).toBe(1);
  });

  it("keeps auto-syncing behind the lock screen, as it did when the sidebar pill owned it", async () => {
    const { useAutoLockStore } = await import("@/lib/hooks/use-auto-lock");
    useAutoLockStore.setState({ isLocked: true });
    const view = await renderLayout(<p>Page content</p>);

    await advance(INTERVAL_MS);

    expect(view.queryByText("Page content")).toBeNull();
    expect(backgroundSyncs()).toBe(1);
    useAutoLockStore.setState({ isLocked: false });
  });

  it("keeps one daemon across navigation and stops it when the layout unmounts", async () => {
    const view = await renderLayout();
    pathname = "/inventory";
    const { DashboardLayout } = await import("@/components/dashboard/dashboard-layout");
    await act(() => {
      view.rerender(<DashboardLayout>{null}</DashboardLayout>);
    });

    await advance(INTERVAL_MS);
    expect(backgroundSyncs()).toBe(1);

    view.unmount();
    await advance(INTERVAL_MS * 3);
    expect(backgroundSyncs()).toBe(1);
  });
});

describe("sync surfaces only display and sync on request", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockSync.mockClear();
    localStorage.setItem("auth_token", "test-token");
  });

  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
  });

  it.each([
    ["sidebar pill", { collapsed: false }],
    ["collapsed sidebar pill", { collapsed: true }],
    ["phone header badge", { collapsed: false, isMobileHeader: true }],
    ["POS badge", { variant: "badge" as const }],
  ])("the %s starts no background sync of its own", async (_name, props) => {
    const { SyncIndicator } = await import("@/components/dashboard/sync-indicator");
    await act(() => {
      render(<SyncIndicator {...props} />);
    });

    await advance(INTERVAL_MS * 3);

    expect(mockSync).not.toHaveBeenCalled();
  });
});
