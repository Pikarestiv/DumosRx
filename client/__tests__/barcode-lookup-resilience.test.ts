import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import initSqlJs from "sql.js";
import { lookupBarcodeMetadata } from "@/lib/utils/barcode-product-lookup";

const originalFetch = globalThis.fetch;
const originalOnLine = Object.getOwnPropertyDescriptor(navigator, "onLine");

function setOnline(value: boolean) {
  Object.defineProperty(navigator, "onLine", { value, configurable: true });
}

function hangingFetch() {
  return vi.fn(
    (_url: string, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
      }),
  );
}

describe("open barcode registry lookup never holds up scanning", () => {
  beforeAll(async () => {
    const core = await import("@/lib/db/core");
    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    const db = new SQL.Database();
    db.run(SCHEMA_SQL);
    core.__setDatabaseForTesting(db);
    core.setActiveStoreId("store-a");
  });

  beforeEach(() => setOnline(true));

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.useRealTimers();
    if (originalOnLine) Object.defineProperty(navigator, "onLine", originalOnLine);
  });

  it("gives up on every registry endpoint and candidate code within about 3 seconds in total", async () => {
    vi.useFakeTimers();
    const fetchMock = hangingFetch();
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    let settled = false;
    let outcome: unknown = "pending";
    const pending = lookupBarcodeMetadata("(01)05000101054321(17)280531(10)B44").then((r) => {
      settled = true;
      outcome = r;
    });

    await vi.advanceTimersByTimeAsync(3000);
    expect(settled).toBe(true);
    expect(outcome).toBeNull();
    await pending;
  });

  it("returns null instead of throwing when the registry request fails or answers garbage", async () => {
    globalThis.fetch = vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))) as unknown as typeof fetch;
    await expect(lookupBarcodeMetadata("5000101054321")).resolves.toBeNull();

    globalThis.fetch = vi.fn(() =>
      Promise.resolve({ ok: true, json: () => Promise.reject(new SyntaxError("bad json")) }),
    ) as unknown as typeof fetch;
    await expect(lookupBarcodeMetadata("5000101054321")).resolves.toBeNull();

    globalThis.fetch = vi.fn(() => Promise.resolve({ ok: false, status: 503 })) as unknown as typeof fetch;
    await expect(lookupBarcodeMetadata("5000101054321")).resolves.toBeNull();
  });

  it("makes no outbound call when the device is offline or the code is empty", async () => {
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    setOnline(false);
    await expect(lookupBarcodeMetadata("5000101054321")).resolves.toBeNull();
    setOnline(true);
    await expect(lookupBarcodeMetadata("   ")).resolves.toBeNull();

    expect(fetchMock).not.toHaveBeenCalled();
  });
});
