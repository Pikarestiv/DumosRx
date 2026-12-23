import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import initSqlJs, { type Database } from "sql.js";
import React, { type ReactNode } from "react";
import type { OnlineOrder } from "@/lib/types/online-order";

vi.mock("idb-keyval", () => ({ get: vi.fn(() => Promise.resolve(undefined)), set: vi.fn(() => Promise.resolve(undefined)) }));

const { api } = vi.hoisted(() => ({
  api: {
    claimOnlineOrder: vi.fn(),
    takeOverOnlineOrder: vi.fn(),
    renewOnlineOrderClaim: vi.fn(),
    releaseOnlineOrderClaim: vi.fn(() => Promise.resolve({ released: true })),
    completeOnlineOrder: vi.fn(),
    allocateOnlineOrderUnits: vi.fn(),
  },
}));
vi.mock("@/lib/api/client", () => ({ apiClient: api }));
vi.mock("@/lib/db/sync-engine", () => ({ sync: vi.fn(() => Promise.resolve({ success: true })) }));
vi.mock("@/lib/context/auth-context", () => ({ useAuth: () => ({ user: { id: "u1" } }) }));
vi.mock("@/lib/context/store-context", () => ({ useStore: () => ({ storeProfile: { id: "store1" }, storeType: "pharmacy" }) }));
vi.mock("@/lib/hooks/use-feature-gate", () => ({ useFeatureGate: () => ({ canSellWithoutStock: false }) }));

const order: OnlineOrder = {
  id: "o1", customer_name: "Jane", total_amount: 1000, payment_method: "in_store", order_status: "pending",
  created_at: new Date().toISOString(), items: [{ id: "i1", product_id: "p1", quantity: 2, unit_price: 500, subtotal: 1000 }],
};

const claimAt = (now: number) => ({
  claim_token: "T1", fulfilment_sale_id: "sale-1",
  claim_expires_at: new Date(now + 300_000).toISOString(), hold_ends_at: new Date(now + 1_800_000).toISOString(),
  server_time: new Date(now).toISOString(), order,
});

describe("useOnlineOrderFulfilment", () => {
  let db: Database;
  let hook: typeof import("@/lib/hooks/use-online-order-fulfilment");

  beforeAll(async () => {
    const core = await import("@/lib/db/core");
    hook = await import("@/lib/hooks/use-online-order-fulfilment");
    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    const { runSchemaMigrations, makeSqlJsAdapter } = await import("@/lib/db/schema-migrations");
    await runSchemaMigrations(makeSqlJsAdapter(db));
    core.__setDatabaseForTesting(db);
    core.setActiveStoreId("store1");
  });

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    Object.defineProperty(navigator, "onLine", { configurable: true, get: () => true });
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
    db.run("DELETE FROM sales; DELETE FROM products; DELETE FROM stock_batches; DELETE FROM stock_movements; DELETE FROM sale_items;");
    db.run(`INSERT INTO products (id, name, selling_price) VALUES ('p1', 'Paracetamol', 500)`);
    db.run(`INSERT INTO stock_batches (id, product_id, quantity, cost_price, is_active, _deleted, store_id) VALUES ('b1', 'p1', 10, 200, 1, 0, 'store1')`);
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });

  afterEach(() => vi.useRealTimers());

  const wrapper = ({ children }: { children: ReactNode }) =>
    React.createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } }) }, children);

  async function held() {
    api.claimOnlineOrder.mockResolvedValue(claimAt(Date.now()));
    const rendered = renderHook(() => hook.useOnlineOrderFulfilment(order), { wrapper });
    await act(async () => { await rendered.result.current.start(); });
    expect(rendered.result.current.phase.name).toBe("held");
    return rendered;
  }

  it("refuses to claim offline and sends nothing", async () => {
    Object.defineProperty(navigator, "onLine", { configurable: true, get: () => false });
    const { result } = renderHook(() => hook.useOnlineOrderFulfilment(order), { wrapper });

    await act(async () => { await result.current.start(); });

    expect(result.current.phase).toMatchObject({ name: "refused" });
    expect(api.claimOnlineOrder).not.toHaveBeenCalled();
  });

  it("renews every minute while active, and stops renewing once the till sits idle or hidden", async () => {
    api.renewOnlineOrderClaim.mockImplementation(() => Promise.resolve({ claim_expires_at: new Date(Date.now() + 300_000).toISOString(), hold_ends_at: new Date(Date.now() + 1_000_000).toISOString(), server_time: new Date().toISOString() }));
    await held();

    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(api.renewOnlineOrderClaim).toHaveBeenCalledTimes(1);

    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(api.renewOnlineOrderClaim).toHaveBeenCalledTimes(1);

    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
    await act(async () => { await vi.advanceTimersByTimeAsync(5 * 60_000); });
    const afterIdle = api.renewOnlineOrderClaim.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(3 * 60_000); });
    expect(api.renewOnlineOrderClaim.mock.calls.length).toBe(afterIdle);
  });

  it("a renew that gets no answer disables confirm and says the hold end time", async () => {
    api.renewOnlineOrderClaim.mockRejectedValue(new Error("Network Error"));
    const { result } = await held();

    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });

    expect(result.current.phase).toMatchObject({ name: "held", connectionLost: true });
    await act(async () => { await result.current.confirm(); });
    expect(api.completeOnlineOrder).not.toHaveBeenCalled();
  });

  it("closing releases the claim with its token", async () => {
    const { result } = await held();

    act(() => result.current.close());

    expect(api.releaseOnlineOrderClaim).toHaveBeenCalledWith("o1", "T1", "store1");
  });

  it("retries an unanswered complete with the same token before claiming anything new", async () => {
    const { result } = await held();
    api.completeOnlineOrder.mockRejectedValueOnce(new Error("Network Error"));
    await act(async () => { await result.current.confirm(); });
    expect(result.current.phase.name).toBe("unknown");

    const second = renderHook(() => hook.useOnlineOrderFulfilment(order), { wrapper });
    api.completeOnlineOrder.mockImplementationOnce((_id: string, _token: string, snapshot: unknown) => Promise.resolve({ snapshot, replayed: true, order }));
    await act(async () => { await second.result.current.start(); });

    expect(api.completeOnlineOrder.mock.calls.map((c) => c[1])).toEqual(["T1", "T1"]);
    expect(api.claimOnlineOrder).toHaveBeenCalledTimes(1);
    expect(second.result.current.phase.name).toBe("done");
    expect(Number(db.exec("SELECT COUNT(*) FROM sales")[0].values[0][0])).toBe(1);
  });

  it("holds picked devices on the server, keeps nothing when it refuses, and drops the claim when the hold lapsed", async () => {
    const { result } = await held();
    api.allocateOnlineOrderUnits.mockResolvedValueOnce({ inventory_unit_ids: ["u1"] })
      .mockRejectedValueOnce(Object.assign(new Error("x"), { status: 409, code: "unit_unavailable", details: { code: "unit_unavailable", message: "IMEI 1 is being packed for another online order. Pick another device.", inventory_unit_id: "u2" } }))
      .mockRejectedValueOnce(Object.assign(new Error("x"), { status: 409, code: "claim_expired", details: { code: "claim_expired" } }));

    let outcome: unknown;
    await act(async () => { outcome = await result.current.allocate({ i1: [{ id: "u1", pickedBy: "scan" }] }); });
    expect(outcome).toEqual({ ok: true });
    expect(api.allocateOnlineOrderUnits).toHaveBeenCalledWith("o1", "T1", [{ online_order_item_id: "i1", inventory_unit_id: "u1", picked_by: "scan" }], "store1");

    await act(async () => { outcome = await result.current.allocate({ i1: [{ id: "u2", pickedBy: "list" }] }); });
    expect(outcome).toEqual({ ok: false, message: "IMEI 1 is being packed for another online order. Pick another device.", unitId: "u2" });
    expect(result.current.phase.name).toBe("held");

    await act(async () => { await result.current.allocate({ i1: [{ id: "u3", pickedBy: "scan" }] }); });
    expect(result.current.phase).toMatchObject({ name: "refused", code: "claim_expired" });
  });

  it("reports a server failure while holding a device as a real error, not as being offline", async () => {
    const { result } = await held();
    api.allocateOnlineOrderUnits.mockRejectedValueOnce(Object.assign(new Error("Server Error"), { status: 500, details: { message: "Server Error" } }));

    let outcome: unknown;
    await act(async () => { outcome = await result.current.allocate({ i1: [{ id: "u1", pickedBy: "scan" }] }); });

    expect(outcome).toEqual({ ok: false, message: "The cloud couldn't hold that device just now. Try again.", unitId: undefined });
    expect(result.current.phase.name).toBe("held");
  });

  it("never asks the server to hold devices while offline", async () => {
    const { result } = await held();
    Object.defineProperty(navigator, "onLine", { configurable: true, get: () => false });

    let outcome: unknown;
    await act(async () => { outcome = await result.current.allocate({ i1: [{ id: "u1", pickedBy: "scan" }] }); });

    expect(outcome).toMatchObject({ ok: false });
    expect(api.allocateOnlineOrderUnits).not.toHaveBeenCalled();
  });
});
