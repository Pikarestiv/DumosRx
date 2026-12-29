import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import initSqlJs, { type SqlJsStatic, type Database } from "sql.js";
import { SCHEMA_SQL } from "@/lib/db/schema";
import { runSchemaMigrations, makeSqlJsAdapter } from "@/lib/db/schema-migrations";
import { getAuthToken } from "@/lib/storage-keys";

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

vi.mock("@/lib/db/sync-engine", () => ({ sync: (...args: unknown[]) => syncMock(...args), isSyncing: () => false }));

function serveCloud(accountStores: { id: string; name: string }[], userStoreId: string | null = null) {
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string) => {
      const body = String(url).endsWith("/login")
        ? { token: "other-account-token", user: { id: "u-new", email: "someone@else.example", name: "Some One", role: "admin", store_id: userStoreId } }
        : String(url).endsWith("/stores")
          ? accountStores
          : {};
      return Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } }));
    }),
  );
}

describe("signing in as someone else with a cloud password", () => {
  let SQL: SqlJsStatic;
  let db: Database;
  let performLogin: typeof import("@/lib/context/auth-login").performLogin;
  let apiClient: typeof import("@/lib/api/client").apiClient;
  const setters = { setUser: vi.fn(), setIsInspecting: vi.fn(), setIsImpersonating: vi.fn() };

  beforeAll(async () => {
    SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    ({ performLogin } = await import("@/lib/context/auth-login"));
    ({ apiClient } = await import("@/lib/api/client"));
  });

  beforeEach(async () => {
    vi.clearAllMocks();
    localStorage.clear();
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    await runSchemaMigrations(makeSqlJsAdapter(db));
    const core = await import("@/lib/db/core");
    core.__setDatabaseForTesting(db);
    db.run("INSERT INTO stores (id, name, _deleted, _synced) VALUES ('old-shop', 'Old Shop', 0, 1)");
    apiClient.setToken("device-token");
    syncMock.mockResolvedValue({ success: true });
  });

  afterEach(() => vi.unstubAllGlobals());

  it("refuses an account that owns none of the device's stores and keeps the device's token", async () => {
    serveCloud([{ id: "new-shop", name: "New Shop" }]);

    await expect(performLogin("someone@else.example", "cloud-password", undefined, setters)).rejects.toThrow(
      /doesn't own the store on this device/,
    );

    expect(getAuthToken()).toBe("device-token");
    expect(setters.setUser).not.toHaveBeenCalled();
  });

  it("still signs in an account whose staff store is the device's", async () => {
    serveCloud([], "old-shop");

    await expect(performLogin("someone@else.example", "cloud-password", undefined, setters)).resolves.toBe(true);

    expect(getAuthToken()).toBe("other-account-token");
  });
});
