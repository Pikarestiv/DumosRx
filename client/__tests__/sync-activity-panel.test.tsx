import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { render, screen, waitFor, fireEvent, cleanup, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React from "react";
import initSqlJs, { type Database } from "sql.js";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
  del: vi.fn(() => Promise.resolve(undefined)),
}));

const FK_ERROR = "[REPORTED] SQLSTATE[23000]: Integrity constraint violation: 1451 Cannot delete or update a parent row";

describe("Sync activity panel", () => {
  let db: Database;
  let core: typeof import("@/lib/db/core");
  let SyncActivityCard: typeof import("@/components/settings/sync-activity/sync-activity-card").SyncActivityCard;
  const onSyncNow = vi.fn();

  beforeAll(async () => {
    core = await import("@/lib/db/core");
    ({ SyncActivityCard } = await import("@/components/settings/sync-activity/sync-activity-card"));
    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    core.__setDatabaseForTesting(db);
  });

  beforeEach(() => {
    db.run("DELETE FROM _sync_queue; DELETE FROM products; DELETE FROM stock_batches;");
    core.setActiveStoreId(null);
    onSyncNow.mockReset();
    Object.defineProperty(navigator, "onLine", { configurable: true, get: () => true });
  });

  afterEach(() => cleanup());

  const queue = (id: number, table: string, recordId: string, retries: number, lastError: string | null) =>
    db.run(
      `INSERT INTO _sync_queue (id, table_name, record_id, operation, payload, retry_count, last_error, next_retry_at, created_at)
       VALUES (?, ?, ?, 'DELETE', '{}', ?, ?, '2099-01-01T00:00:00.000Z', '2026-12-22T12:46:25.000Z')`,
      [id, table, recordId, retries, lastError],
    );

  const mount = () =>
    render(
      React.createElement(
        QueryClientProvider,
        { client: new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } }) },
        React.createElement(SyncActivityCard, { onSyncNow }),
      ),
    );

  it("says everything is synced when the queue is empty", async () => {
    mount();
    expect(await screen.findByText("Everything is synced.")).toBeTruthy();
  });

  it("shows a change the moment it is queued locally, without a reload", async () => {
    mount();
    await screen.findByText("Everything is synced.");

    const { insert } = await import("@/lib/db/base-helpers");
    await insert("products", { name: "Vitamin C 1000mg" });

    expect(await screen.findByText("Product: Vitamin C 1000mg", undefined, { timeout: 1000 })).toBeTruthy();
    expect(screen.queryByText("Everything is synced.")).toBeNull();
  });

  it("offers Retry now on a retryable item and sends it straight away", async () => {
    queue(1, "sales", "s-1", 6, "Failed to fetch");
    mount();

    fireEvent.click(await screen.findByRole("button", { name: /retry now/i }));

    await waitFor(() => expect(onSyncNow).toHaveBeenCalledTimes(1));
    expect(db.exec("SELECT retry_count, next_retry_at FROM _sync_queue")[0].values).toEqual([[0, null]]);
  });

  it("explains a blocked item in plain language and offers no retry or discard", async () => {
    db.run("INSERT INTO products (id, name) VALUES ('p1', 'test paracetamol 500mg')");
    db.run("INSERT INTO stock_batches (id, product_id, batch_number) VALUES ('b1', 'p1', 'Opening Stock')");
    queue(1, "stock_batches", "b1", 24, FK_ERROR);
    mount();

    const row = (await screen.findByText("Stock Batch: Test Paracetamol 500mg · Opening Stock")).closest("li") as HTMLElement;
    expect(within(row).getByText("Blocked")).toBeTruthy();
    expect(within(row).getByText(/conflicts with data already stored there/)).toBeTruthy();
    expect(row.textContent).not.toMatch(/SQLSTATE/);
    expect(within(row).queryByRole("button")).toBeNull();
    expect(screen.queryByRole("button", { name: /discard/i })).toBeNull();
  });

  it("shows the offline state and does not try to sync while offline", async () => {
    Object.defineProperty(navigator, "onLine", { configurable: true, get: () => false });
    queue(1, "sales", "s-1", 6, "Failed to fetch");
    mount();

    expect(await screen.findByText(/You are offline/)).toBeTruthy();
    expect((screen.getByRole("button", { name: /sync now/i }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(await screen.findByRole("button", { name: /retry now/i }));
    await waitFor(() =>
      expect(db.exec("SELECT retry_count FROM _sync_queue")[0].values).toEqual([[0]]),
    );
    expect(onSyncNow).not.toHaveBeenCalled();
  });
});
