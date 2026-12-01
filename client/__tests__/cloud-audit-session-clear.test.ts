import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import type { AuditItem } from "@/components/stock-batch/stock-audits";
import type { CloudAuditSessionItem } from "@/lib/api/audit-sessions";

vi.mock("@/lib/utils/device-id", () => ({ getDeviceId: () => "TILL-A" }));
vi.mock("@/lib/utils/device-label", () => ({ getDeviceLabel: () => "Front till" }));
vi.mock("@/lib/storage-keys", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getStoredActiveStoreId: () => "store-1",
  getStoredUser: () => ({ id: "user-1" }),
}));
vi.mock("@/lib/api/token-manager", () => ({ getToken: () => "jwt" }));
vi.mock("@/lib/api/client", () => ({
  apiClient: { getBaseURL: () => "https://api.test/api/v1" },
}));
vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));

import {
  mergeCloudItemsIntoLocal,
  useCloudAuditSession,
} from "@/lib/hooks/use-cloud-audit-session";
import { useAuditCounting } from "@/lib/hooks/use-audit-counting";
import { useStockAuditDraftStore } from "@/lib/hooks/use-stock-audit-draft";
import { isAuditItemCounted } from "@/components/stock-batch/audit-derivations";
import { json, session } from "./helpers/cloud-audit-session-harness";

const soap: AuditItem = {
  id: "p1",
  name: "Visita Soap Big",
  sku: "V",
  category: "c",
  systemQty: 21,
  costPrice: 345.6667,
  sellingPrice: 500,
  countedCostPrice: 345.6667,
  countedSellingPrice: 500,
};

const cloudCount: CloudAuditSessionItem = {
  product_id: "p1",
  system_quantity: 21,
  counted: true,
  counted_quantity: 21,
  cost_price: 345.67,
  counted_cost_price: 345.67,
  selling_price: 500,
  counted_selling_price: 500,
  counted_at: "2026-11-30T10:00:00Z",
};

function statefulServer(initial: CloudAuditSessionItem[]) {
  const rows = new Map(initial.map((row) => [row.product_id, row]));
  global.fetch = vi.fn((url: string, init?: RequestInit) => {
    if (url.includes("/active")) {
      return Promise.resolve(json({ success: true, session: session({ items: [...rows.values()] }) }));
    }
    if (url.endsWith("/sync-items")) {
      const body = JSON.parse(String(init?.body)) as { items: CloudAuditSessionItem[] };
      body.items.forEach((row) => rows.set(row.product_id, row));
    }
    return Promise.resolve(json({ success: true, last_synced_at: null }));
  }) as unknown as typeof fetch;
  return rows;
}

async function openCount() {
  const hook = renderHook(() => useCloudAuditSession("store-1"));
  await act(async () => {
    await hook.result.current.initSession(useStockAuditDraftStore.getState().items);
  });
  return hook;
}

const row = () => useStockAuditDraftStore.getState().items[0];

function untick() {
  const { result } = renderHook(() => useAuditCounting());
  act(() => {
    result.current.cancelPendingCounts("p1");
    result.current.updateLedgerItem("p1", { countedQty: undefined, counted: false });
  });
}

describe("un-counting a Cycle Count row in a cloud-backed session", () => {
  beforeEach(() => {
    localStorage.clear();
    useStockAuditDraftStore.setState({
      items: [{ ...soap, counted: true, countedQty: 21, countedAt: "2026-11-30T10:00:00Z" }],
      drafts: {},
      cloudSessionId: null,
      cloudSessionIds: {},
      activeStoreId: null,
      loadedStoreId: null,
    });
  });

  afterEach(() => vi.useRealTimers());

  it("shares the cleared row with the cloud session so reopening the count keeps it cleared", async () => {
    const cloud = statefulServer([cloudCount]);
    const first = await openCount();

    untick();
    vi.useFakeTimers();
    act(() => first.result.current.queueSync(useStockAuditDraftStore.getState().items));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });
    vi.useRealTimers();
    first.unmount();

    expect(cloud.get("p1")).toMatchObject({ counted: false, counted_quantity: null });
    await openCount();
    expect(isAuditItemCounted(row())).toBe(false);
  });

  it("keeps a row cleared on reopen even when the clear never reached the cloud", async () => {
    statefulServer([cloudCount]);
    untick();

    await openCount();

    expect(isAuditItemCounted(row())).toBe(false);
    expect(row().countedQty).toBeUndefined();
  });

  it("can be cleared after a cloud merge brought back the cloud's rounded prices", () => {
    useStockAuditDraftStore.setState({
      items: [{ ...soap, counted: true, countedQty: 21, countedAt: "2026-11-30T10:00:00Z", countedCostPrice: 345.67 }],
    });

    untick();

    expect(isAuditItemCounted(row())).toBe(false);
  });
});

describe("merging a cloud count into a row cleared on this till", () => {
  const cleared: AuditItem = { ...soap, counted: false, countedAt: "2026-11-30T10:05:00Z" };

  it("keeps the clear when the cloud count is older", () => {
    const [merged] = mergeCloudItemsIntoLocal([cleared], [cloudCount]);
    expect(isAuditItemCounted(merged)).toBe(false);
  });

  it("takes a cloud count made after the clear", () => {
    const [merged] = mergeCloudItemsIntoLocal(
      [cleared],
      [{ ...cloudCount, counted_quantity: 19, counted_at: "2026-11-30T10:10:00Z" }],
    );
    expect(merged.countedQty).toBe(19);
  });

  it("does not turn the cloud's 2-decimal copy of an unchanged price into a price edit", () => {
    const [merged] = mergeCloudItemsIntoLocal([soap], [cloudCount]);
    expect(merged.countedQty).toBe(21);
    expect(merged.countedCostPrice).toBe(345.6667);
  });

  it("still takes a price another till changed during its count", () => {
    const [merged] = mergeCloudItemsIntoLocal([soap], [{ ...cloudCount, counted_selling_price: 550 }]);
    expect(merged.countedSellingPrice).toBe(550);
  });
});
