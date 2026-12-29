import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import initSqlJs, { type SqlJsStatic, type Database } from "sql.js";
import { SCHEMA_SQL } from "@/lib/db/schema";
import { runSchemaMigrations, makeSqlJsAdapter } from "@/lib/db/schema-migrations";
import { getAuthToken } from "@/lib/storage-keys";
import { getToken } from "@/lib/api/token-manager";

const { routerPushMock, syncMock, loginMock } = vi.hoisted(() => ({
  routerPushMock: vi.fn(),
  syncMock: vi.fn(),
  loginMock: vi.fn(() => Promise.resolve(true)),
}));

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

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: routerPushMock }),
  useSearchParams: () => new URLSearchParams("tab=setup&step=cloud"),
}));

vi.mock("@/lib/db/sync-engine", () => ({
  sync: (...args: unknown[]) => syncMock(...args),
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}));

vi.mock("@/lib/context/auth-context", async () => {
  const { useCloudLink } = await import("@/lib/hooks/use-cloud-link");
  return {
    useAuth: () => ({
      ...useCloudLink({ user: null, setUser: () => {}, setIsCloudLinked: () => {}, setIsImpersonating: () => {} }),
      login: loginMock,
      logout: vi.fn(),
      isCloudLinked: true,
    }),
  };
});

type CloudStore = { id: string; name: string };

function serveCloud(accountStores: CloudStore[]) {
  const seenTokens: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string, init?: RequestInit) => {
      const auth = (init?.headers as Record<string, string> | undefined)?.Authorization;
      if (auth) seenTokens.push(auth);
      const body = String(url).endsWith("/login")
        ? { token: "new-account-token", user: { id: "u-new", email: "owner@new.example", name: "New", role: "store_owner" } }
        : String(url).endsWith("/stores")
          ? accountStores
          : {};
      return Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } }));
    }),
  );
  return seenTokens;
}

describe("linking a device keeps the sales already on it", () => {
  let SQL: SqlJsStatic;
  let db: Database;
  let core: typeof import("@/lib/db/core");
  let apiClient: typeof import("@/lib/api/client").apiClient;
  let useOnboarding: typeof import("@/app/setup/use-onboarding").useOnboarding;

  const count = (sql: string) => Number(db.exec(sql)[0]?.values[0]?.[0] ?? 0);

  function seedDevice(stores: CloudStore[], unsentSalesInFirstStore: number) {
    for (const s of stores) db.run("INSERT INTO stores (id, name, _deleted) VALUES (?, ?, 0)", [s.id, s.name]);
    for (let i = 1; i <= unsentSalesInFirstStore; i++) {
      db.run(
        "INSERT INTO sales (id, transaction_number, subtotal, total_amount, store_id) VALUES (?, ?, 1000, 1000, ?)",
        [`sale-${i}`, `TXN-${i}`, stores[0].id],
      );
      db.run(
        "INSERT INTO _sync_queue (table_name, record_id, operation, payload, created_at) VALUES ('sales', ?, 'INSERT', '{}', ?)",
        [`sale-${i}`, new Date().toISOString()],
      );
    }
  }

  beforeAll(async () => {
    SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    core = await import("@/lib/db/core");
    ({ apiClient } = await import("@/lib/api/client"));
    ({ useOnboarding } = await import("@/app/setup/use-onboarding"));
  });

  beforeEach(async () => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    localStorage.clear();
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    await runSchemaMigrations(makeSqlJsAdapter(db));
    core.__setDatabaseForTesting(db);
    apiClient.setToken("old-account-token");
    syncMock.mockResolvedValue({ success: true });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  async function pickStore(accountStores: CloudStore[], storeId: string) {
    const { result } = renderHook(() => useOnboarding());
    await act(() => result.current.handleCloudRestore("owner@example.com", "secret"));
    if (accountStores.length > 1) {
      act(() => result.current.setSelectedStoreId(storeId));
      await act(() => result.current.handleSelectStoreConfirm());
    }
    return result;
  }

  it("links to branch B on a device holding branches A and B without asking to wipe or deleting A's unsent sales", async () => {
    const branches = [{ id: "branch-a", name: "Branch A" }, { id: "branch-b", name: "Branch B" }];
    seedDevice(branches, 3);
    serveCloud(branches);

    const result = await pickStore(branches, "branch-b");

    expect(result.current.showConfirmSwitch).toBe(false);
    expect(routerPushMock.mock.calls.map(([url]) => String(url))).toContain("?tab=setup&step=syncing");
    expect(core.getActiveStoreId()).toBe("branch-b");
    expect(count("SELECT COUNT(*) FROM sales")).toBe(3);
    expect(count("SELECT COUNT(*) FROM _sync_queue WHERE table_name = 'sales'")).toBe(3);
    expect(count("SELECT COUNT(*) FROM stores")).toBe(2);
  });

  it("adds a branch of the same account that is not on the device yet instead of wiping the one that is", async () => {
    seedDevice([{ id: "branch-a", name: "Branch A" }], 3);
    const account = [{ id: "branch-a", name: "Branch A" }, { id: "branch-c", name: "Branch C" }];
    serveCloud(account);

    const result = await pickStore(account, "branch-c");

    expect(result.current.showConfirmSwitch).toBe(false);
    expect(core.getActiveStoreId()).toBe("branch-c");
    expect(count("SELECT COUNT(*) FROM sales WHERE store_id = 'branch-a'")).toBe(3);
  });

  it("still asks before wiping when the account owns none of the stores on the device", async () => {
    seedDevice([{ id: "old-shop", name: "Old Shop" }], 3);
    const account = [{ id: "new-shop", name: "New Shop" }];
    serveCloud(account);

    const result = await pickStore(account, "new-shop");

    expect(result.current.showConfirmSwitch).toBe(true);
    expect(result.current.pendingStoreName).toBe("Old Shop");
    expect(count("SELECT COUNT(*) FROM sales")).toBe(3);
  });

  it("keeps the old account's token saved while the wipe is unconfirmed and after Cancel", async () => {
    seedDevice([{ id: "old-shop", name: "Old Shop" }], 1);
    const seenTokens = serveCloud([{ id: "new-shop", name: "New Shop" }]);

    const result = await pickStore([{ id: "new-shop", name: "New Shop" }], "new-shop");
    expect(result.current.showConfirmSwitch).toBe(true);
    expect(seenTokens).toContain("Bearer new-account-token");
    expect(getAuthToken()).toBe("old-account-token");

    await act(() => result.current.cancelCloudRestoreSwitch());

    expect(getToken()).toBe("old-account-token");
    expect(getAuthToken()).toBe("old-account-token");
    expect(count("SELECT COUNT(*) FROM sales")).toBe(1);
  });

  it("saves the new account's token only once the wipe is confirmed", async () => {
    seedDevice([{ id: "old-shop", name: "Old Shop" }], 0);
    serveCloud([{ id: "new-shop", name: "New Shop" }]);

    const result = await pickStore([{ id: "new-shop", name: "New Shop" }], "new-shop");
    await act(() => result.current.confirmCloudRestoreSwitch());

    expect(getToken()).toBe("new-account-token");
    expect(getAuthToken()).toBe("new-account-token");
    expect(core.getActiveStoreId()).toBe("new-shop");
    expect(count("SELECT COUNT(*) FROM stores WHERE id = 'old-shop'")).toBe(0);
  });
});
