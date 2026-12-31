import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import initSqlJs, { type SqlJsStatic, type Database } from "sql.js";
import { SCHEMA_SQL } from "@/lib/db/schema";
import { runSchemaMigrations, makeSqlJsAdapter } from "@/lib/db/schema-migrations";
import { hashPin } from "@/lib/utils/pin-hash";
import { formatCurrency } from "@/lib/utils";
import { drainInputOtpSyncTimeouts } from "./helpers/input-otp-timers";

const { syncMock } = vi.hoisted(() => ({ syncMock: vi.fn() }));

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(async () => {}),
  del: vi.fn(async () => {}),
}));

vi.mock("@/lib/db/tab-lock", () => ({
  initWriterLock: vi.fn(async () => {}),
  isWriterTab: () => true,
  onWriterTabChange: () => () => {},
  onPromotionFailed: () => () => {},
  requestWriterHandoff: vi.fn(),
  forceWriterTakeover: vi.fn(),
}));

vi.mock("@/lib/db/sync-engine", () => ({
  sync: (...args: unknown[]) => syncMock(...args),
}));

drainInputOtpSyncTimeouts();

if (!globalThis.ResizeObserver) {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
}

const SALE_TOTALS = [1000, 1500, 2000, 900, 1100, 1200, 1300, 1400, 1600, 1700, 2200, 2500];

describe("StoreSwitchConfirmDialog with unsynced sales on the device", () => {
  let SQL: SqlJsStatic;
  let db: Database;
  let StoreSwitchConfirmDialog: typeof import("@/components/auth/store-switch-confirm-dialog").StoreSwitchConfirmDialog;

  const count = (sql: string) => Number(db.exec(sql)[0]?.values[0]?.[0] ?? 0);
  const now = () => new Date().toISOString();
  const queue = (table: string, id: string, op = "INSERT") =>
    db.run("INSERT INTO _sync_queue (table_name, record_id, operation, payload, created_at) VALUES (?, ?, ?, '{}', ?)", [table, id, op, now()]);

  function seedSale(id: string, total: number) {
    db.run("INSERT INTO sales (id, transaction_number, subtotal, total_amount, store_id) VALUES (?, ?, ?, ?, 'old-shop')", [id, `TXN-${id}`, total, total]);
    db.run("INSERT INTO sale_items (id, sale_id, product_id, quantity, unit_price, total_price) VALUES (?, ?, 'p1', 1, ?, ?)", [`${id}-line`, id, total, total]);
    queue("sales", id);
    queue("sale_items", `${id}-line`);
  }

  function seedUser(id: string, role: string, pin: string) {
    db.run("INSERT INTO users (id, username, pin, role, store_id, is_active) VALUES (?, ?, ?, ?, 'old-shop', 1)", [id, id, hashPin(pin), role]);
  }

  function renderDialog() {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(
      <StoreSwitchConfirmDialog open currentStoreName="Old Shop" targetStoreName="New Shop" onConfirm={onConfirm} onCancel={onCancel} />,
    );
    return { onConfirm, onCancel };
  }

  async function deleteWithPin(pin: string) {
    const input = screen.getByLabelText("Owner or admin PIN") as HTMLInputElement;
    fireEvent.change(input, { target: { value: pin } });
    fireEvent.click(screen.getByRole("button", { name: "Delete and continue" }));
    await waitFor(() => expect(input.value).toBe(""));
  }

  beforeAll(async () => {
    SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    ({ StoreSwitchConfirmDialog } = await import("@/components/auth/store-switch-confirm-dialog"));
  });

  beforeEach(async () => {
    vi.clearAllMocks();
    localStorage.clear();
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    await runSchemaMigrations(makeSqlJsAdapter(db));
    const core = await import("@/lib/db/core");
    core.__setDatabaseForTesting(db);
    db.run("INSERT INTO stores (id, name, currency, _deleted) VALUES ('old-shop', 'Old Shop', 'NGN', 0)");
    db.run("INSERT INTO products (id, name, store_id) VALUES ('p1', 'Paracetamol', 'old-shop')");
    seedUser("owner", "admin", "1234");
    seedUser("cashier", "sales_staff", "5555");
    syncMock.mockResolvedValue({ success: false, error: "Network error" });
  });

  it("names how many sales are unsynced and what they are worth, apart from the other changes", async () => {
    SALE_TOTALS.forEach((total, i) => seedSale(`s${i}`, total));
    for (let i = 0; i < 5; i++) queue("products", `edit-${i}`, "UPDATE");
    queue("audit_logs", "log-1");

    renderDialog();

    expect(await screen.findByRole("heading", { name: "12 sales haven't synced" })).toBeTruthy();
    const body = screen.getByText(/only on this device/).textContent ?? "";
    expect(body).toContain(`They're worth ${formatCurrency(18_400, "NGN")}`);
    expect(body).toContain("Setting it up for New Shop deletes them.");
    expect(body).toContain("5 other changes haven't synced either.");
    expect(screen.getByRole("button", { name: "Sync them first" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Delete and continue" })).toBeNull();
  });

  it("counts a sale the cloud refused as unsynced", async () => {
    seedSale("refused", 700);
    db.run("DELETE FROM _sync_queue");
    db.run("INSERT INTO _sync_conflicts (table_name, record_id, reason, detected_at) VALUES ('sales', 'refused', 'permission_denied', ?)", [now()]);

    renderDialog();

    expect(await screen.findByRole("heading", { name: "1 sale hasn't synced" })).toBeTruthy();
    expect(screen.getByText(/only on this device/).textContent).toContain(`It's worth ${formatCurrency(700, "NGN")}`);
  });

  it("continues on its own once Sync them first has sent every change", async () => {
    seedSale("s1", 1000);
    syncMock.mockImplementation(() => {
      db.run("DELETE FROM _sync_queue");
      return Promise.resolve({ success: true });
    });
    const { onConfirm } = renderDialog();

    fireEvent.click(await screen.findByRole("button", { name: "Sync them first" }));

    await waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(1));
    expect(syncMock).toHaveBeenCalledWith(true);
  });

  it("offers Delete and continue only after a failed sync, and only an owner or admin PIN unlocks it", async () => {
    seedSale("s1", 1000);
    const { onConfirm, onCancel } = renderDialog();

    fireEvent.click(await screen.findByRole("button", { name: "Sync them first" }));
    await screen.findByRole("button", { name: "Delete and continue" });

    await deleteWithPin("5555");
    expect(screen.getByText("That PIN isn't an owner's or admin's on this device.")).toBeTruthy();
    await deleteWithPin("9999");
    expect(onConfirm).not.toHaveBeenCalled();
    expect(count("SELECT COUNT(*) FROM _sync_queue WHERE table_name = 'sales'")).toBe(1);

    await deleteWithPin("1234");
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
  });

  it("refuses to delete when a sale arrived after the numbers were shown", async () => {
    seedSale("s1", 1000);
    const { onConfirm } = renderDialog();
    fireEvent.click(await screen.findByRole("button", { name: "Sync them first" }));
    await screen.findByRole("button", { name: "Delete and continue" });

    seedSale("s2", 2000);
    await deleteWithPin("1234");

    expect(await screen.findByRole("heading", { name: "2 sales haven't synced" })).toBeTruthy();
    expect(onConfirm).not.toHaveBeenCalled();
    expect(count("SELECT COUNT(*) FROM sales")).toBe(2);
  });

  it("keeps the short confirm when nothing is unsynced, but re-checks before wiping", async () => {
    const { onConfirm, onCancel } = renderDialog();
    const wipe = await screen.findByRole("button", { name: "Wipe & Sync New Store" });

    seedSale("late", 500);
    fireEvent.click(wipe);

    expect(await screen.findByRole("heading", { name: "1 sale hasn't synced" })).toBeTruthy();
    expect(onConfirm).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
  });

  it("confirms the short wipe without also reporting a cancel", async () => {
    const { onConfirm, onCancel } = renderDialog();

    fireEvent.click(await screen.findByRole("button", { name: "Wipe & Sync New Store" }));

    await waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(1));
    expect(onCancel).not.toHaveBeenCalled();
  });

  it("cancels without deleting anything", async () => {
    seedSale("s1", 1000);
    const { onConfirm, onCancel } = renderDialog();

    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
    expect(count("SELECT COUNT(*) FROM sales")).toBe(1);
  });
});
