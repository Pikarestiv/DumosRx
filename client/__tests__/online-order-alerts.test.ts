import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OnlineOrder } from "@/lib/types/online-order";
import { describeNewOrders, playOnlineOrderChime, takeNewOrders } from "@/lib/online-orders/alerts";
import { sanitizeChimePreference } from "@/lib/store/use-online-order-chime";
import { formatPendingBadge } from "@/lib/hooks/use-online-orders";
import { OnlineOrdersApiClient } from "@/lib/api/client-online-orders";

const order = (id: string, minutesAgo: number, name = "Jane"): OnlineOrder => ({
  id, customer_name: name, total_amount: 100, payment_method: "in_store", order_status: "pending",
  created_at: new Date(Date.now() - minutesAgo * 60_000).toISOString(), items: [],
});

describe("online order alerts", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.unstubAllGlobals());

  it("seeds silently on the first run except orders under ten minutes old, then alerts once per id", () => {
    expect(takeNewOrders("s1", [order("old", 60), order("fresh", 2)]).map((o) => o.id)).toEqual(["fresh"]);
    expect(takeNewOrders("s1", [order("old", 60), order("fresh", 2)])).toEqual([]);
    expect(takeNewOrders("s1", [order("old", 60), order("fresh", 2), order("later", 90)]).map((o) => o.id)).toEqual(["later"]);
  });

  it("keeps a separate seen set per store", () => {
    takeNewOrders("s1", [order("a", 1)]);
    expect(takeNewOrders("s2", [order("a", 1)]).map((o) => o.id)).toEqual(["a"]);
  });

  it("groups several new orders into one message", () => {
    expect(describeNewOrders([order("a", 1, "Ada")])).toBe("New online order from Ada");
    expect(describeNewOrders([order("a", 1), order("b", 1), order("c", 1)])).toBe("3 new online orders");
  });

  it("chimes by default and keeps an explicit off, ignoring junk", () => {
    expect(sanitizeChimePreference(undefined)).toEqual({ chimeEnabled: true });
    expect(sanitizeChimePreference({ chimeEnabled: "no" })).toEqual({ chimeEnabled: true });
    expect(sanitizeChimePreference({ chimeEnabled: false })).toEqual({ chimeEnabled: false });
  });

  it("swallows an autoplay refusal instead of throwing", () => {
    class BlockedAudio {
      constructor() {
        throw new DOMException("not allowed", "NotAllowedError");
      }
    }
    vi.stubGlobal("AudioContext", BlockedAudio);
    expect(() => playOnlineOrderChime()).not.toThrow();
  });

  it("caps the badge at 50+ when the server has more", () => {
    expect(formatPendingBadge(3, false)).toBe("3");
    expect(formatPendingBadge(50, true)).toBe("50+");
  });

  it("sends the chosen store and till on every online-order call, and releases with keepalive", async () => {
    localStorage.setItem("dumos_active_store_id", "active-store");
    const fetchMock = vi.fn(() => Promise.resolve(new Response(JSON.stringify({ orders: [] }), { status: 200, headers: { "content-type": "application/json" } })));
    vi.stubGlobal("fetch", fetchMock);
    const client = new OnlineOrdersApiClient();

    await client.getOnlineOrders("branch-2", "pending");
    await client.releaseOnlineOrderClaim("o1", "T1", "branch-2");

    const calls = fetchMock.mock.calls as unknown as [string, RequestInit][];
    const [listUrl, listInit] = calls[0];
    expect(listUrl).toContain("/app/online-orders?status=pending");
    expect((listInit.headers as Record<string, string>)["X-Store-Id"]).toBe("branch-2");
    expect((listInit.headers as Record<string, string>)["X-App-Version"]).toBeTruthy();
    expect((listInit.headers as Record<string, string>)["X-Device-Id"]).toMatch(/^DRX-/);
    expect(calls[1][1].keepalive).toBe(true);
  });
});
