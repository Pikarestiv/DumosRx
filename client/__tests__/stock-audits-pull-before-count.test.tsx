import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { StrictMode } from "react";
import { render, screen, fireEvent, waitFor, within, act, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { AuditItem } from "@/components/stock-batch/stock-audits";
import type { SyncResult } from "@/lib/db/sync-engine/types";

vi.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: ({ count, estimateSize }: { count: number; estimateSize: () => number }) => ({
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({ key: index, index, start: index * estimateSize(), size: estimateSize() })),
    getTotalSize: () => count * estimateSize(),
    measureElement: () => {},
    scrollToIndex: vi.fn(),
  }),
}));
vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({ storeProfile: { id: "store-1", name: "Test Pharmacy" } }),
}));
vi.mock("@/lib/context/auth-context", () => ({ useAuth: () => ({ user: { id: "u1" } }) }));
vi.mock("@/lib/hooks/use-permissions", () => ({ useHasPermission: () => true }));

let engineSyncing = false;
const syncMock = vi.fn<() => Promise<SyncResult>>();
vi.mock("@/lib/db/sync-engine", () => ({
  sync: () => syncMock(),
  isSyncing: () => engineSyncing,
  SYNC_IN_PROGRESS_ERROR: "Sync already in progress",
}));

let cloudStock = 10;
vi.mock("@/lib/db/queries/products", () => ({
  getProductsWithDetails: vi.fn(() => Promise.resolve([{ id: "a", name: "Amoxil", stock_quantity: cloudStock }])),
}));
vi.mock("@/lib/db/queries/inventory", () => ({ getProductStockQuantity: vi.fn(() => Promise.resolve(cloudStock)) }));
vi.mock("@/lib/hooks/use-stock-audit-mutation", () => ({
  useSubmitStockAuditMutation: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/lib/hooks/use-count-freshness", () => ({ useCountFreshness: () => ({ shouldWarn: false }) }));
vi.mock("@/lib/utils/device-id", () => ({ getDeviceId: () => "TILL-A" }));
vi.mock("@/lib/db/DatabaseProvider", () => ({
  useDatabase: () => ({ isReady: true, isOffline: false, isTauriApp: false, isReadOnlyTab: false, error: null }),
}));
vi.mock("@/lib/api/client", () => ({ apiClient: { getBaseURL: () => "https://api.test/api/v1" } }));

import { StockAudits } from "@/components/stock-batch/stock-audits";
import { useStockAuditDraftStore } from "@/lib/hooks/use-stock-audit-draft";
import { PRE_COUNT_PULL_DEADLINE_MS } from "@/lib/hooks/use-pre-audit-sync";
import { recordSyncOutcome } from "@/lib/db/sync-engine/sync-outcome";
import { APP_EVENTS, emitAppEvent } from "@/lib/events";

const SYNCING_BANNER_REGEX = /Syncing the latest stock in the background/;
const countBox = () => screen.queryByRole("checkbox", { name: /Mark Amoxil as counted/ });
const originalOnLine = Object.getOwnPropertyDescriptor(navigator, "onLine");

function setOnline(value: boolean) {
  Object.defineProperty(navigator, "onLine", { value, configurable: true });
}

function renderAudit({ strict = false } = {}) {
  const tree = (
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <StockAudits onClose={vi.fn()} />
    </QueryClientProvider>
  );
  return render(strict ? <StrictMode>{tree}</StrictMode> : tree);
}

function cloudSessionHeldBy(tillId: string) {
  const session = { id: "S1", store_id: "store-1", status: "in_progress", active_till_id: tillId, lease_version: 1, submitted_stock_audit_id: null, items: [] };
  global.fetch = vi.fn(() =>
    Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ success: true, session }) }),
  ) as unknown as typeof fetch;
}

const RESUMED: AuditItem[] = [
  { id: "a", name: "Amoxil", sku: "A-1", category: "c", systemQty: 9, baselineQty: 9, countedQty: 7, counted: true },
];

describe("Cycle Count syncs stock in background and reports post-sync changes", () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem("auth_token", "token");
    setOnline(true);
    engineSyncing = false;
    cloudStock = 10;
    syncMock.mockReset();
    global.fetch = vi.fn(() =>
      Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ success: true, session: null }) }),
    ) as unknown as typeof fetch;
    useStockAuditDraftStore.setState({ items: [], activeStoreId: null, loadedStoreId: null });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    if (originalOnLine) Object.defineProperty(navigator, "onLine", originalOnLine);
    localStorage.clear();
  });

  it("opens cached catalog immediately while syncing in background, then reports what changed", async () => {
    let finishSync: (r: SyncResult) => void = () => {};
    syncMock.mockReturnValue(new Promise((resolve) => (finishSync = resolve)));
    renderAudit();

    expect(await screen.findByText(SYNCING_BANNER_REGEX)).toBeTruthy();
    await waitFor(() => expect(countBox()).not.toBeNull());
    expect(useStockAuditDraftStore.getState().items.map((i) => i.systemQty)).toEqual([10]);
    expect(screen.getByRole("button", { name: /Review & submit/ }).hasAttribute("disabled")).toBe(true);

    cloudStock = 4;
    finishSync({ success: true, pushed: 0, pulled: 1 });

    await waitFor(() =>
      expect(useStockAuditDraftStore.getState().items.map((i) => i.systemQty)).toEqual([4]),
    );
    expect(screen.queryByText(SYNCING_BANNER_REGEX)).toBeNull();
    expect(screen.getByText(/Latest stock synced — 1 stock qty updated: Amoxil \(10 → 4\)/)).toBeTruthy();
  });

  it("tells the user when background sync finishes with zero stock changes", async () => {
    syncMock.mockResolvedValue({ success: true, pushed: 0, pulled: 0 });
    renderAudit();

    await waitFor(() =>
      expect(screen.getByText(/Latest stock synced.*no stock quantities changed/i)).toBeTruthy(),
    );
  });

  it("waits for a sync another caller already has in flight, then pulls again", async () => {
    engineSyncing = true;
    syncMock
      .mockResolvedValueOnce({ success: false, pushed: 0, pulled: 0, error: "Sync already in progress" })
      .mockResolvedValueOnce({ success: true, pushed: 0, pulled: 0 });
    renderAudit();

    expect(await screen.findByText(SYNCING_BANNER_REGEX)).toBeTruthy();
    engineSyncing = false;

    await waitFor(() => expect(syncMock).toHaveBeenCalledTimes(2));
  });

  it("counts offline against the till's last sync, and says so", async () => {
    setOnline(false);
    renderAudit();

    await waitFor(() => expect(countBox()).not.toBeNull());
    expect(syncMock).not.toHaveBeenCalled();
    expect(screen.getByRole("note").textContent).toContain("measured against stock as of its last sync");
  });

  it("locks row editing when an online pull fails, and Retry unlocks after pulling again", async () => {
    syncMock
      .mockResolvedValueOnce({ success: false, pushed: 0, pulled: 0, error: "Server unreachable" })
      .mockResolvedValueOnce({ success: true, pushed: 0, pulled: 0 });
    renderAudit();

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Server unreachable");
    await waitFor(() => expect(countBox()?.hasAttribute("disabled")).toBe(true));

    fireEvent.click(within(alert).getByRole("button", { name: "Retry" }));

    await waitFor(() => expect(countBox()?.hasAttribute("disabled")).toBe(false));
    expect(syncMock).toHaveBeenCalledTimes(2);
  });

  it("lets the counter count anyway only after confirming the risk in a dialog", async () => {
    syncMock.mockResolvedValue({ success: false, pushed: 0, pulled: 0, error: "Server unreachable" });
    renderAudit();

    const alert = await screen.findByRole("alert");
    await waitFor(() => expect(countBox()?.hasAttribute("disabled")).toBe(true));
    fireEvent.click(within(alert).getByRole("button", { name: "Count anyway" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain("another till");
    expect(screen.queryByRole("checkbox", { name: /Mark Amoxil as counted/, hidden: true })?.hasAttribute("disabled")).toBe(true);

    fireEvent.click(within(dialog).getByRole("button", { name: "Count anyway" }));

    await waitFor(() => expect(countBox()?.hasAttribute("disabled")).toBe(false));
    expect(screen.getByRole("note")).toBeTruthy();
  });

  it("leaves a resumed draft's counted rows and baselines untouched by the pull", async () => {
    const resumed: AuditItem[] = [
      { id: "a", name: "Amoxil", sku: "A-1", category: "c", systemQty: 9, baselineQty: 9, countedQty: 7, counted: true },
    ];
    useStockAuditDraftStore.setState({ items: resumed });
    cloudStock = 3;
    syncMock.mockResolvedValue({ success: true, pushed: 0, pulled: 1 });
    renderAudit();

    await waitFor(() => expect(screen.queryByText(SYNCING_BANNER_REGEX)).toBeNull());
    const [row] = useStockAuditDraftStore.getState().items;
    expect(row).toMatchObject({ systemQty: 9, baselineQty: 9, countedQty: 7, counted: true });
    expect(useStockAuditDraftStore.getState().items).toHaveLength(1);
  });

  it("flags a row counted DURING background sync whose stock changed, and holds review until it is confirmed", async () => {
    let finishSync: (r: SyncResult) => void = () => {};
    syncMock.mockReturnValue(new Promise((resolve) => (finishSync = resolve)));
    renderAudit();

    const qtyInput = await screen.findByLabelText("Counted quantity for Amoxil");
    fireEvent.change(qtyInput, { target: { value: "6" } });
    await waitFor(() =>
      expect(useStockAuditDraftStore.getState().items[0].countedQty).toBe(6),
    );
    expect(useStockAuditDraftStore.getState().items[0].baselineQty).toBe(10);

    cloudStock = 4;
    finishSync({ success: true, pushed: 0, pulled: 1 });

    const notice = await screen.findByRole("status", { name: /Stock changed during sync for Amoxil/ });
    expect(notice.textContent).toContain("Stock changed during sync, confirm your count");
    expect(notice.textContent).toContain("You counted 6");
    expect(notice.textContent).toContain("system now 4");
    expect(useStockAuditDraftStore.getState().items[0]).toMatchObject({ countedQty: 6, systemQty: 4 });
    const review = screen.getByRole("button", { name: /Review & submit/ });
    expect(review.hasAttribute("disabled")).toBe(true);
    expect(screen.getByText(/Confirm 1 row whose stock changed during sync/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Confirm count for Amoxil" }));

    await waitFor(() => expect(review.hasAttribute("disabled")).toBe(false));
    expect(screen.queryByRole("status", { name: /Stock changed during sync for Amoxil/ })).toBeNull();
    expect(useStockAuditDraftStore.getState().items[0]).toMatchObject({ countedQty: 6, baselineQty: 4 });
  });

  it("hides the new system quantity on a flagged row in Blind Count", async () => {
    let finishSync: (r: SyncResult) => void = () => {};
    syncMock.mockReturnValue(new Promise((resolve) => (finishSync = resolve)));
    renderAudit();

    const qtyInput = await screen.findByLabelText("Counted quantity for Amoxil");
    fireEvent.click(screen.getByRole("button", { name: /Blind Count/i }));
    fireEvent.change(qtyInput, { target: { value: "6" } });
    await waitFor(() => expect(useStockAuditDraftStore.getState().items[0].countedQty).toBe(6));

    cloudStock = 4;
    finishSync({ success: true, pushed: 0, pulled: 1 });

    const notice = await screen.findByRole("status", { name: /Stock changed during sync for Amoxil/ });
    expect(notice.textContent).toContain("You counted 6");
    expect(notice.textContent).not.toContain("system now");
  });

  it("does not flag a row counted during a sync that changed nothing", async () => {
    let finishSync: (r: SyncResult) => void = () => {};
    syncMock.mockReturnValue(new Promise((resolve) => (finishSync = resolve)));
    renderAudit();

    fireEvent.change(await screen.findByLabelText("Counted quantity for Amoxil"), { target: { value: "6" } });
    await waitFor(() => expect(useStockAuditDraftStore.getState().items[0].countedQty).toBe(6));

    finishSync({ success: true, pushed: 0, pulled: 0 });

    await waitFor(() => expect(screen.queryByText(SYNCING_BANNER_REGEX)).toBeNull());
    expect(screen.queryByRole("status", { name: /Stock changed during sync/ })).toBeNull();
    expect(screen.getByRole("button", { name: /Review & submit/ }).hasAttribute("disabled")).toBe(false);
  });

  it("lets counting start when the pull landed but this till's own push batch was rejected", async () => {
    syncMock.mockResolvedValue({ success: false, pushed: 0, pulled: 1, error: "1 batch(es) failed to push; will retry automatically" });
    renderAudit();

    await waitFor(() => expect(screen.getByRole("note").textContent).toContain("didn't upload"));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("gives up waiting on a pull that never answers, and offers Retry and Count anyway", async () => {
    vi.useFakeTimers();
    syncMock.mockReturnValue(new Promise(() => {}));
    renderAudit();
    expect(screen.getByText(SYNCING_BANNER_REGEX)).toBeTruthy();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(PRE_COUNT_PULL_DEADLINE_MS);
    });

    const alert = screen.getByRole("alert");
    expect(within(alert).getByRole("button", { name: "Retry" })).toBeTruthy();
    expect(within(alert).getByRole("button", { name: "Count anyway" })).toBeTruthy();
  });

  it("waits past 16s for an in-flight sync to settle instead of failing with Sync already in progress", async () => {
    vi.useFakeTimers();
    engineSyncing = true;
    syncMock
      .mockResolvedValueOnce({ success: false, pushed: 0, pulled: 0, error: "Sync already in progress" })
      .mockResolvedValueOnce({ success: true, pushed: 0, pulled: 1 });
    renderAudit();
    expect(screen.getByText(SYNCING_BANNER_REGEX)).toBeTruthy();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000);
    });
    expect(screen.queryByRole("alert")).toBeNull();

    engineSyncing = false;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });

    expect(countBox()?.hasAttribute("disabled")).toBe(false);
    expect(syncMock).toHaveBeenCalledTimes(2);
  });

  it("auto-recovers from the timeout screen when the app sync completes afterward", async () => {
    vi.useFakeTimers();
    syncMock.mockReturnValue(new Promise(() => {}));
    renderAudit();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(PRE_COUNT_PULL_DEADLINE_MS);
    });
    expect(screen.getByRole("alert")).toBeTruthy();

    cloudStock = 7;
    await act(async () => {
      recordSyncOutcome({ success: true, pushed: 0, pulled: 4 });
      emitAppEvent(APP_EVENTS.syncCompleted, { updatedTables: ["stock_batches"] });
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.queryByRole("alert")).toBeNull();
    expect(countBox()?.hasAttribute("disabled")).toBe(false);
    expect(useStockAuditDraftStore.getState().items.map((i) => i.systemQty)).toEqual([7]);
  });

  it("does not show the stale or sync-summary notice for a store whose plan has no cloud sync", async () => {
    syncMock.mockResolvedValue({ success: false, pushed: 0, pulled: 0, error: "Cloud sync is disabled on your current plan" });
    renderAudit();

    await waitFor(() => expect(screen.queryByText(SYNCING_BANNER_REGEX)).toBeNull());
    expect(screen.queryByRole("note")).toBeNull();
    expect(screen.queryByText(/Latest stock synced/)).toBeNull();
  });

  it("keeps Review & submit shut on a resumed draft until the pull has settled", async () => {
    useStockAuditDraftStore.setState({ items: RESUMED });
    syncMock.mockResolvedValue({ success: false, pushed: 0, pulled: 0, error: "Server unreachable" });
    renderAudit();

    await screen.findByRole("alert");
    expect(screen.getByRole("button", { name: /Review & submit/ }).hasAttribute("disabled")).toBe(true);
  });

  it("offers a read-only viewer of another till's count Retry but never Count anyway", async () => {
    useStockAuditDraftStore.setState({ items: RESUMED });
    cloudSessionHeldBy("TILL-B");
    syncMock.mockResolvedValue({ success: false, pushed: 0, pulled: 0, error: "Server unreachable" });
    renderAudit();

    const alert = await screen.findByRole("alert");
    await waitFor(() => expect(within(alert).queryByRole("button", { name: "Count anyway" })).toBeNull());
    expect(within(alert).getByRole("button", { name: "Retry" })).toBeTruthy();
  });

  it("pulls once under StrictMode's double effect, and never once the screen has closed", async () => {
    syncMock.mockResolvedValue({ success: true, pushed: 0, pulled: 0 });
    renderAudit({ strict: true });
    await waitFor(() => expect(screen.queryByText(SYNCING_BANNER_REGEX)).toBeNull());
    expect(syncMock).toHaveBeenCalledTimes(1);

    syncMock.mockClear();
    renderAudit().unmount();
    await act(async () => {
      await Promise.resolve();
    });
    expect(syncMock).not.toHaveBeenCalled();
  });
});
