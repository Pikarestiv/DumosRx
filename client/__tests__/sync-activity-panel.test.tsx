import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { render, screen, waitFor, fireEvent, cleanup, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React, { act } from "react";
import initSqlJs, { type Database } from "sql.js";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
  del: vi.fn(() => Promise.resolve(undefined)),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({ storeProfile: { id: "st1", name: "Pikalocal", currency: "NGN", auto_sync_enabled: 0, auto_sync_interval: 15 } }),
}));
let mockRole = "store_owner";
vi.mock("@/lib/context/auth-context", () => ({
  useAuth: () => ({ isImpersonating: false, user: { id: "u1", role: mockRole }, permissionGroup: null }),
}));
let mockCanCloudSync = true;
vi.mock("@/lib/hooks/use-feature-gate", () => ({
  useFeatureGate: () => ({ canCloudSync: mockCanCloudSync, minimumSyncIntervalMinutes: 15, getUpgradeMessage: () => "", withRestriction: (fn: () => void) => fn }),
}));

if (!window.matchMedia) {
  window.matchMedia = ((query: string) => ({
    matches: false, media: query, onchange: null, addListener: () => {}, removeListener: () => {},
    addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

const FK = "[REPORTED] SQLSTATE[23000]: Integrity constraint violation: 1451 Cannot delete or update a parent row";

describe("Data & sync with the sync activity design", () => {
  let db: Database;
  let core: typeof import("@/lib/db/core");
  let DataSettings: typeof import("@/components/settings/data-settings").DataSettings;
  const handleSync = vi.fn();
  const fetchSpy = vi.fn();

  beforeAll(async () => {
    core = await import("@/lib/db/core");
    ({ DataSettings } = await import("@/components/settings/data-settings"));
    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    core.__setDatabaseForTesting(db);
  });

  beforeEach(() => {
    db.run("DELETE FROM _sync_queue; DELETE FROM products; DELETE FROM stock_batches; DELETE FROM sales;");
    core.setActiveStoreId(null);
    handleSync.mockReset();
    mockRole = "store_owner";
    mockCanCloudSync = true;
    fetchSpy.mockReset().mockResolvedValue({ ok: true, json: () => Promise.resolve({}) });
    vi.stubGlobal("fetch", fetchSpy);
    localStorage.setItem("auth_token", "t");
    Object.defineProperty(navigator, "onLine", { configurable: true, get: () => true });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  const enqueue = (id: number, table: string, recordId: string, op: string, retries: number, error: string | null, nextRetry: string | null = null) =>
    db.run(
      `INSERT INTO _sync_queue (id, table_name, record_id, operation, payload, retry_count, last_error, next_retry_at, created_at)
       VALUES (?, ?, ?, ?, '{}', ?, ?, ?, '2026-12-22T12:46:25.000Z')`,
      [id, table, recordId, op, retries, error, nextRetry],
    );

  const seedRefusedDeletes = () => {
    for (let i = 1; i <= 5; i++) {
      db.run("INSERT INTO products (id, name) VALUES (?, ?)", [`p${i}`, `test product ${i}`]);
      db.run("INSERT INTO stock_batches (id, product_id, batch_number) VALUES (?, ?, 'Opening Stock')", [`b${i}`, `p${i}`]);
      enqueue(i, "stock_batches", `b${i}`, "DELETE", 24, FK);
    }
  };

  const mount = () =>
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
        <DataSettings
          isCloudLinked
          handleSync={handleSync}
          handleForceFullResync={vi.fn()}
          setIsCloudLinkOpen={vi.fn()}
          handleDownloadBackup={vi.fn()}
          handleRestoreBackup={vi.fn()}
          handleRestoreBackupTauri={vi.fn()}
          isTauri={false}
          autoSyncEnabled={false}
          setAutoSyncEnabled={vi.fn()}
          autoSyncInterval="15"
          setAutoSyncInterval={vi.fn()}
          handleSaveAutoSyncSettings={vi.fn()}
        />
      </QueryClientProvider>,
    );

  it("says Up to date with nothing queued and offers one Sync now", async () => {
    mount();
    expect(await screen.findByText("Up to date")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Sync now" })).toHaveLength(1);
  });

  it("shows the five refused deletions as one card, with names and codes only under Details", async () => {
    seedRefusedDeletes();
    mount();

    expect(await screen.findByText("1 thing needs you")).toBeTruthy();
    const card = (await screen.findByText("5 deleted stock batches weren't accepted")).closest("li") as HTMLElement;
    expect(card.textContent).not.toMatch(/SQLSTATE|stock_batches|server_error/);
    expect(within(card).queryByRole("button", { name: /retry/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /discard/i })).toBeNull();

    fireEvent.click(within(card).getByRole("button", { name: "Details" }));

    expect(await within(card).findByText("Test Product 3 · Opening Stock")).toBeTruthy();
    expect(within(card).getByText("server_error")).toBeTruthy();
  });

  const refusedCard = async () =>
    (await screen.findByText(/deleted stock batches weren't accepted/)).closest("li") as HTMLElement;
  const remount = async () => {
    cleanup();
    mount();
    return refusedCard();
  };

  it("remembers a sent report on the device and offers Send again instead", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-12-23T10:00:00.000Z"));
    seedRefusedDeletes();
    mount();

    fireEvent.click(within(await refusedCard()).getByRole("button", { name: "Send to support" }));

    const card = await remount();
    expect(within(card).getByText(/^Report sent \d{2}\/\d{2}\/2026/)).toBeTruthy();
    expect(within(card).getByRole("button", { name: "Send again" })).toBeTruthy();
    expect(within(card).queryByRole("button", { name: "Send to support" })).toBeNull();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(String(fetchSpy.mock.calls[0][0])).toMatch(/\/support$/);
    vi.useRealTimers();
  });

  it("holds Send again for 60 seconds after a send, then resends and moves the time on", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-12-23T10:00:00.000Z"));
    seedRefusedDeletes();
    mount();
    const card = await refusedCard();

    fireEvent.click(within(card).getByRole("button", { name: "Send to support" }));
    const again = (await within(card).findByRole("button", { name: "Send again" })) as HTMLButtonElement;
    expect(again.disabled).toBe(true);
    const firstAt = JSON.parse(localStorage.getItem("dumos_sync_reports_sent") ?? "[]")[0].at;

    await act(async () => {
      await Promise.resolve();
    });
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    await waitFor(() => expect(again.disabled).toBe(false));
    fireEvent.click(again);

    await waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(JSON.parse(localStorage.getItem("dumos_sync_reports_sent") ?? "[]")[0].at).not.toBe(firstAt),
    );
    vi.useRealTimers();
  });

  it("asks again once the stuck set changes", async () => {
    seedRefusedDeletes();
    mount();
    fireEvent.click(within(await refusedCard()).getByRole("button", { name: "Send to support" }));
    await within(await refusedCard()).findByRole("button", { name: "Send again" });

    db.run("INSERT INTO products (id, name) VALUES ('p6', 'test product 6')");
    db.run("INSERT INTO stock_batches (id, product_id, batch_number) VALUES ('b6', 'p6', 'Opening Stock')");
    enqueue(6, "stock_batches", "b6", "DELETE", 24, FK);
    const card = await remount();

    expect(within(card).getByText("6 deleted stock batches weren't accepted")).toBeTruthy();
    expect(within(card).getByRole("button", { name: "Send to support" })).toBeTruthy();
  });

  it("keeps Send to support and remembers nothing when the report fails", async () => {
    fetchSpy.mockResolvedValue({ ok: false, status: 500, json: () => Promise.resolve({}) });
    seedRefusedDeletes();
    mount();
    const card = await refusedCard();

    fireEvent.click(within(card).getByRole("button", { name: "Send to support" }));

    expect(await within(card).findByText(/didn't send/)).toBeTruthy();
    expect(localStorage.getItem("dumos_sync_reports_sent")).toBeNull();
    expect(within(await remount()).getByRole("button", { name: "Send to support" })).toBeTruthy();
  });

  it("goes grey and waits offline, with Sync now disabled and the browser-data warning", async () => {
    Object.defineProperty(navigator, "onLine", { configurable: true, get: () => false });
    db.run("INSERT INTO sales (id, transaction_number, subtotal, total_amount) VALUES ('s1', 'T1', 100, 100)");
    enqueue(1, "sales", "s1", "INSERT", 0, null);
    mount();

    expect(await screen.findByText("Waiting for internet")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Sync now" }) as HTMLButtonElement).disabled).toBe(true);
    expect(await screen.findByText(/clear your browser data/)).toBeTruthy();
  });

  it("shows a newly queued change without a reload", async () => {
    mount();
    await screen.findByText("Up to date");

    const { insert } = await import("@/lib/db/base-helpers");
    await insert("customers", { first_name: "Ngozi", last_name: "Eze" });

    expect(await screen.findByText("New customer · Ngozi Eze", undefined, { timeout: 1000 })).toBeTruthy();
    expect(await screen.findByText("1 change waiting to send")).toBeTruthy();
  });

  const PLAN_OFF = "Cloud sync is disabled on your current plan. Please upgrade to a premium plan to backup your data.";
  const refuseByPlan = async () => {
    const { recordSyncOutcome } = await import("@/lib/db/sync-engine/sync-outcome");
    recordSyncOutcome({ success: false, pushed: 0, pulled: 0, error: PLAN_OFF, code: "SYNC_DISABLED" });
  };

  it("says the plan has no cloud sync, not that DumosRx is unreachable, and offers Billing to the owner", async () => {
    db.run("INSERT INTO sales (id, transaction_number, subtotal, total_amount) VALUES ('s1', 'T1', 100, 100)");
    enqueue(1, "sales", "s1", "INSERT", 0, null);
    await refuseByPlan();
    mount();

    expect(await screen.findByText("Cloud sync isn't included in your plan")).toBeTruthy();
    expect(await screen.findByText("1 change is saved on this device. Upgrade to back it up and sync other devices.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open Billing" }).getAttribute("href")).toBe("/settings/billing");
    expect(screen.queryByText(/can't reach DumosRx/i)).toBeNull();
    expect(screen.queryByText(/needs? you/)).toBeNull();
  });

  it("asks staff who can't open Billing to go to the owner", async () => {
    mockRole = "cashier";
    await refuseByPlan();
    mount();

    expect(await screen.findByText("Your work is saved on this device. Ask the owner to upgrade the plan to back it up and sync other devices.")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Open Billing" })).toBeNull();
  });

  it("says the plan has no cloud sync once, not again in an amber note", async () => {
    mockCanCloudSync = false;
    await refuseByPlan();
    mount();

    expect(await screen.findByText("Cloud sync isn't included in your plan")).toBeTruthy();
    expect(screen.queryByText(/doesn't include cloud backups/)).toBeNull();
  });

  it("keeps the plan note while no sync has been refused yet", async () => {
    mockCanCloudSync = false;
    mount();

    expect(await screen.findByText(/doesn't include cloud backups/)).toBeTruthy();
  });

  it("turns a change refused as sync_disabled into a Billing fix, or an ask to the owner, never Send to support", async () => {
    db.run("INSERT INTO products (id, name) VALUES ('p1', 'peak milk')");
    enqueue(1, "products", "p1", "UPDATE", 1, "sync_disabled");
    mount();

    const card = (await screen.findByText("Cloud sync isn't included in your plan")).closest("li") as HTMLElement;
    expect(within(card).getByRole("button", { name: "Open Billing" })).toBeTruthy();
    expect(within(card).queryByRole("button", { name: "Send to support" })).toBeNull();

    cleanup();
    mockRole = "cashier";
    mount();
    const staffCard = (await screen.findByText("Cloud sync isn't included in your plan")).closest("li") as HTMLElement;
    expect(within(staffCard).getByText("Ask the owner to upgrade the plan.")).toBeTruthy();
    expect(within(staffCard).queryByRole("button", { name: "Open Billing" })).toBeNull();
  });

  it("offers Retry now on a retrying change, which clears its backoff and syncs", async () => {
    db.run("INSERT INTO products (id, name) VALUES ('p1', 'peak milk')");
    enqueue(1, "products", "p1", "UPDATE", 2, "Failed to fetch", "2099-01-01T00:00:00.000Z");
    mount();

    expect(await screen.findByText(/Slow connection/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /retry now/i }));

    await waitFor(() => expect(handleSync).toHaveBeenCalledTimes(1));
    expect(db.exec("SELECT retry_count, next_retry_at FROM _sync_queue")[0].values).toEqual([[0, null]]);
  });
});
