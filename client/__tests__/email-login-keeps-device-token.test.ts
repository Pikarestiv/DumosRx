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

function serveCloud(accountStores: { id: string; name: string }[] | "offline", userStoreId: string | null = null) {
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string) => {
      if (accountStores === "offline" && String(url).endsWith("/stores")) return Promise.reject(new TypeError("Failed to fetch"));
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

  const signedOutTokens = () =>
    vi
      .mocked(fetch)
      .mock.calls.filter(([url]) => String(url).endsWith("/logout"))
      .map(([, init]) => (init?.headers as Record<string, string>).Authorization);

  it("signs the refused account's token out, and not the device's", async () => {
    serveCloud([{ id: "new-shop", name: "New Shop" }]);

    await expect(performLogin("someone@else.example", "cloud-password", undefined, setters)).rejects.toThrow();

    await vi.waitFor(() => expect(signedOutTokens()).toEqual(["Bearer other-account-token"]));
    expect(getAuthToken()).toBe("device-token");
  });

  describe("on a device whose store has never reached the cloud", () => {
    beforeEach(() => {
      db.run("INSERT INTO _sync_queue (table_name, record_id, operation, payload, created_at) VALUES ('stores', 'old-shop', 'INSERT', '{}', ?)", [
        new Date().toISOString(),
      ]);
    });

    it("refuses an account that already has stores instead of uploading the device's store to it", async () => {
      serveCloud([{ id: "new-shop", name: "New Shop" }]);

      await expect(performLogin("someone@else.example", "cloud-password", undefined, setters)).rejects.toThrow(
        /already has its own stores/,
      );

      expect(getAuthToken()).toBe("device-token");
      expect(setters.setUser).not.toHaveBeenCalled();
      expect(syncMock).not.toHaveBeenCalled();
      await vi.waitFor(() => expect(signedOutTokens()).toEqual(["Bearer other-account-token"]));
    });

    it("refuses staff of another store too", async () => {
      serveCloud([], "elsewhere-shop");

      await expect(performLogin("someone@else.example", "cloud-password", undefined, setters)).rejects.toThrow(
        /already has its own stores/,
      );

      expect(getAuthToken()).toBe("device-token");
    });

    it("still signs in a brand-new account that owns no stores yet", async () => {
      serveCloud([]);

      await expect(performLogin("someone@else.example", "cloud-password", undefined, setters)).resolves.toBe(true);

      expect(getAuthToken()).toBe("other-account-token");
      expect(signedOutTokens()).toEqual([]);
    });
  });

  it("still signs in an account whose staff store is the device's", async () => {
    serveCloud([], "old-shop");

    await expect(performLogin("someone@else.example", "cloud-password", undefined, setters)).resolves.toBe(true);

    expect(getAuthToken()).toBe("other-account-token");
  });

  describe("when the account's stores can't be fetched", () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["setTimeout"] });
      serveCloud("offline", null);
    });
    afterEach(() => vi.useRealTimers());

    async function settle<T>(promise: Promise<T>) {
      await vi.advanceTimersByTimeAsync(10_000);
      return promise;
    }

    it("still signs in staff of the device's store", async () => {
      serveCloud("offline", "old-shop");

      await expect(settle(performLogin("someone@else.example", "cloud-password", undefined, setters))).resolves.toBe(true);

      expect(getAuthToken()).toBe("other-account-token");
    });

    it("refuses another account with a retry message and links nothing", async () => {
      const attempt = performLogin("someone@else.example", "cloud-password", undefined, setters);
      attempt.catch(() => {});

      await expect(settle(attempt)).rejects.toThrow(
        "Couldn't check this account against the data on this device. Connect to the internet and try again.",
      );

      expect(getAuthToken()).toBe("device-token");
      expect(setters.setUser).not.toHaveBeenCalled();
      expect(syncMock).not.toHaveBeenCalled();
    });
  });
});
