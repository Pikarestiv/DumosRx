import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import initSqlJs, { type Database } from "sql.js";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));

type FakeResponse = {
  ok: boolean;
  status: number;
  headers: { get: (h: string) => string | null };
  json: () => Promise<unknown>;
  text: () => Promise<string>;
};

const jsonHeaders = { get: (h: string) => (h.toLowerCase() === "content-type" ? "application/json" : null) };

const cutBody = (): FakeResponse => ({
  ok: true,
  status: 200,
  headers: jsonHeaders,
  json: () => Promise.reject(new TypeError("network error")),
  text: () => Promise.reject(new TypeError("network error")),
});

const truncatedBody = (): FakeResponse => ({
  ok: true,
  status: 200,
  headers: jsonHeaders,
  json: () => Promise.reject(new SyntaxError("Unexpected end of JSON input")),
  text: () => Promise.resolve('{"success":true,"changes":{"products":[{"id":"p'),
});

const pageWithProduct = (): FakeResponse => {
  const body = JSON.stringify({
    success: true,
    server_timestamp: "2026-11-20T00:00:00.000000Z",
    changes: {
      products: [
        { id: "prod-cut", name: "Arrived After Cut", _deleted: 0, updated_at: "2026-11-19T00:00:00.000000Z", _version: 1 },
      ],
    },
    has_more: { products: false },
  });
  return {
    ok: true,
    status: 200,
    headers: jsonHeaders,
    json: () => Promise.resolve(JSON.parse(body)),
    text: () => Promise.resolve(body),
  };
};

describe("pullChanges retries a pull page whose response body was cut", () => {
  let db: Database;
  let pullChanges: typeof import("@/lib/db/sync-engine/pull").pullChanges;
  let pullResponses: Array<() => FakeResponse>;
  let pullBodies: Array<Record<string, unknown>>;
  const originalFetch = global.fetch;

  const productNames = (): string[] => {
    const res = db.exec(`SELECT name FROM products ORDER BY id`);
    return res.length ? res[0].values.map((v) => String(v[0])) : [];
  };

  const settle = async <T,>(promise: Promise<T>): Promise<{ value?: T; error?: unknown }> => {
    let outcome: { value?: T; error?: unknown } | null = null;
    promise.then(
      (value) => (outcome = { value }),
      (error) => (outcome = { error }),
    );
    for (let i = 0; i < 200 && outcome === null; i++) {
      await vi.advanceTimersByTimeAsync(1000);
    }
    if (outcome === null) throw new Error("pullChanges did not settle");
    return outcome;
  };

  beforeAll(async () => {
    const core = await import("@/lib/db/core");
    ({ pullChanges } = await import("@/lib/db/sync-engine/pull"));
    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    core.__setDatabaseForTesting(db);
  });

  beforeEach(async () => {
    db.run(`DELETE FROM _sync_state; DELETE FROM _sync_queue; DELETE FROM products;`);
    localStorage.removeItem("auth_token_issued_at");
    const { setToken } = await import("@/lib/api/token-manager");
    setToken("tok");
    pullResponses = [];
    pullBodies = [];
    global.fetch = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (!url.includes("/sync/pull")) {
        return Promise.resolve({ ok: true, status: 200, headers: jsonHeaders, json: () => Promise.resolve({}) });
      }
      pullBodies.push(JSON.parse(String(init?.body)));
      const next = pullResponses.shift();
      if (!next) throw new Error("unexpected extra pull request");
      return Promise.resolve(next());
    }) as unknown as typeof fetch;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });

  afterEach(async () => {
    vi.useRealTimers();
    global.fetch = originalFetch;
    const { clearToken } = await import("@/lib/api/token-manager");
    clearToken();
  });

  it("completes the round when the first response stream is cut once", async () => {
    pullResponses.push(cutBody, pageWithProduct);

    const { value, error } = await settle(pullChanges());

    expect(error).toBeUndefined();
    expect(value?.pulled).toBe(1);
    expect(productNames()).toEqual(["Arrived After Cut"]);
    expect(pullBodies).toHaveLength(2);
    expect(pullBodies[1].page_limit).toBeUndefined();
  });

  it("asks for a smaller page after the same-size retries are all cut", async () => {
    pullResponses.push(cutBody, cutBody, cutBody, pageWithProduct);

    const { error } = await settle(pullChanges());

    expect(error).toBeUndefined();
    expect(productNames()).toEqual(["Arrived After Cut"]);
    expect(pullBodies.map((b) => b.page_limit)).toEqual([undefined, undefined, undefined, 100]);
  });

  it("surfaces the original body-unreadable error after bounded attempts when the cut persists", async () => {
    pullResponses.push(cutBody, cutBody, cutBody, cutBody);

    const { error } = await settle(pullChanges());

    expect((error as Error).message).toMatch(
      /^Expected JSON from .*\/app\/sync\/pull but got a non-JSON 200 response \(content-type: application\/json, TypeError, body unreadable\)$/,
    );
    expect(pullBodies).toHaveLength(4);
    expect(productNames()).toEqual([]);
  });

  it("does not retry a body that arrived but is not valid JSON", async () => {
    pullResponses.push(truncatedBody, pageWithProduct);

    const { error } = await settle(pullChanges());

    expect((error as Error).message).toMatch(/SyntaxError/);
    expect(pullBodies).toHaveLength(1);
    expect(productNames()).toEqual([]);
  });
});
