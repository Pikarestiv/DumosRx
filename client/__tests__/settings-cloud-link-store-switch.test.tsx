import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import initSqlJs, { type SqlJsStatic, type Database } from "sql.js";
import { SCHEMA_SQL } from "@/lib/db/schema";
import { runSchemaMigrations, makeSqlJsAdapter } from "@/lib/db/schema-migrations";
import { getAuthToken } from "@/lib/storage-keys";

const { syncMock, logoutMock, navigateMock, toastSuccess } = vi.hoisted(() => ({
  syncMock: vi.fn(),
  logoutMock: vi.fn(),
  navigateMock: vi.fn(),
  toastSuccess: vi.fn(),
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

vi.mock("@/lib/db/sync-engine", () => ({ sync: (...args: unknown[]) => syncMock(...args) }));
vi.mock("@/lib/utils/full-page-navigate", () => ({ navigateWithFullReload: navigateMock }));
vi.mock("sonner", () => ({ toast: { success: toastSuccess, error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/context/store-context", () => ({ useStore: () => ({ storeProfile: null }) }));

vi.mock("@/lib/context/auth-context", async () => {
  const { useCloudLink } = await import("@/lib/hooks/use-cloud-link");
  return {
    useAuth: () => ({
      ...useCloudLink({ user: null, setUser: () => {}, setIsCloudLinked: () => {}, setIsImpersonating: () => {} }),
      logout: logoutMock,
    }),
  };
});

if (!globalThis.ResizeObserver) {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
}

const cloud = { storesDown: false };

function serveCloud(
  accountStores: { id: string; name: string }[],
  userStoreId: string | null = null,
  codeStoreId: string | undefined = "new-shop",
) {
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string) => {
      if (cloud.storesDown && String(url).endsWith("/stores")) return Promise.resolve(new Response("{}", { status: 503 }));
      const body = String(url).endsWith("/login")
        ? { token: "new-account-token", user: { id: "u-new", email: "owner@new.example", name: "New", role: "store_owner", store_id: userStoreId } }
        : String(url).endsWith("/relink-code/consume")
          ? { token: "relink-token", store_id: codeStoreId, user: { id: "u-new", email: "owner@new.example", name: "New", role: "store_owner" } }
          : String(url).endsWith("/stores")
            ? accountStores
            : {};
      return Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } }));
    }),
  );
}

const fetchCalls = (endpoint: string) =>
  vi.mocked(fetch).mock.calls.filter(([url]) => String(url).endsWith(endpoint));
const signedOutTokens = () =>
  fetchCalls("/logout").map(([, init]) => (init?.headers as Record<string, string>).Authorization);
const storedAnywhere = (token: string) => JSON.stringify({ ...localStorage, ...sessionStorage }).includes(token);

describe("Settings' cloud link never saves another account's token over unsent sales", () => {
  let SQL: SqlJsStatic;
  let db: Database;
  let CloudLinkDialog: typeof import("@/components/settings/cloud-link-dialog").CloudLinkDialog;
  let apiClient: typeof import("@/lib/api/client").apiClient;

  const count = (sql: string) => Number(db.exec(sql)[0]?.values[0]?.[0] ?? 0);
  const queue = (table: string, id: string) =>
    db.run("INSERT INTO _sync_queue (table_name, record_id, operation, payload, created_at) VALUES (?, ?, 'INSERT', '{}', ?)", [
      table,
      id,
      new Date().toISOString(),
    ]);

  function seedUnsentSale() {
    db.run("INSERT INTO sales (id, transaction_number, subtotal, total_amount, store_id) VALUES ('s1', 'TXN-1', 1000, 1000, 'old-shop')");
    queue("sales", "s1");
  }

  function linkWithPassword() {
    const onOpenChange = vi.fn();
    const onSuccess = vi.fn();
    render(<CloudLinkDialog open onOpenChange={onOpenChange} onSuccess={onSuccess} />);
    fireEvent.change(screen.getByLabelText("Cloud Email"), { target: { value: "owner@new.example" } });
    fireEvent.change(screen.getByLabelText("Cloud Password"), { target: { value: "secret" } });
    fireEvent.click(screen.getByRole("button", { name: "Link account" }));
    return { onOpenChange, onSuccess };
  }

  function linkWithCode() {
    const onSuccess = vi.fn();
    render(<CloudLinkDialog open onOpenChange={vi.fn()} onSuccess={onSuccess} />);
    fireEvent.click(screen.getByRole("button", { name: "Have a re-link code?" }));
    fireEvent.change(screen.getByLabelText("Re-link Code"), { target: { value: "ABCD2345" } });
    fireEvent.click(screen.getByRole("button", { name: "Link this device" }));
    return { onSuccess };
  }

  beforeAll(async () => {
    SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    ({ CloudLinkDialog } = await import("@/components/settings/cloud-link-dialog"));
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
    db.run("INSERT INTO stores (id, name, currency, _deleted, _synced) VALUES ('old-shop', 'Old Shop', 'NGN', 0, 1)");
    apiClient.setToken("old-account-token");
    syncMock.mockResolvedValue({ success: false, error: "Network error" });
    cloud.storesDown = false;
  });

  afterEach(() => vi.unstubAllGlobals());

  it("keeps the old token and shows the unsent sale when the account owns none of the device's stores", async () => {
    seedUnsentSale();
    serveCloud([{ id: "new-shop", name: "New Shop" }]);

    const { onSuccess } = linkWithPassword();

    expect(await screen.findByRole("heading", { name: "1 sale hasn't synced" })).toBeTruthy();
    expect(getAuthToken()).toBe("old-account-token");
    expect(onSuccess).not.toHaveBeenCalled();
    expect(count("SELECT COUNT(*) FROM _sync_queue WHERE table_name = 'sales'")).toBe(1);
  });

  it("keeps the old token after Cancel and deletes nothing", async () => {
    seedUnsentSale();
    serveCloud([{ id: "new-shop", name: "New Shop" }]);

    linkWithPassword();
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));

    await waitFor(() => expect(screen.queryByRole("heading", { name: "1 sale hasn't synced" })).toBeNull());
    expect(getAuthToken()).toBe("old-account-token");
    expect(count("SELECT COUNT(*) FROM sales")).toBe(1);
  });

  it("links straight away, as before, when the account owns the device's store", async () => {
    seedUnsentSale();
    serveCloud([{ id: "old-shop", name: "Old Shop" }]);

    const { onSuccess } = linkWithPassword();

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(getAuthToken()).toBe("new-account-token");
    expect(screen.queryByRole("heading", { name: "1 sale hasn't synced" })).toBeNull();
  });

  it("links straight away when the account is staff of the device's store, which /stores does not list", async () => {
    serveCloud([], "old-shop");

    const { onSuccess } = linkWithPassword();

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(getAuthToken()).toBe("new-account-token");
  });

  it("links straight away when the device's store has never reached the cloud, so the account adopts it", async () => {
    queue("stores", "old-shop");
    serveCloud([]);

    const { onSuccess } = linkWithPassword();

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(getAuthToken()).toBe("new-account-token");
  });

  it("with nothing unsent, wipes the device and sends the user to Setup's sign-in only once confirmed", async () => {
    serveCloud([{ id: "new-shop", name: "New Shop" }]);

    linkWithPassword();
    expect(await screen.findByRole("heading", { name: "Confirm Store Switch" })).toBeTruthy();
    expect(count("SELECT COUNT(*) FROM stores")).toBe(1);

    fireEvent.click(screen.getByRole("button", { name: "Wipe & Sync New Store" }));

    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith("/login?tab=setup&step=cloud"));
    expect(count("SELECT COUNT(*) FROM stores")).toBe(0);
    expect(getAuthToken()).toBeNull();
    expect(logoutMock).toHaveBeenCalled();
  });

  it("links a re-link code for the device's own store straight away", async () => {
    seedUnsentSale();
    serveCloud([], null, "old-shop");

    const { onSuccess } = linkWithCode();

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(getAuthToken()).toBe("relink-token");
  });

  it("keeps the old token and shows the unsent sale when a re-link code is for another store", async () => {
    seedUnsentSale();
    serveCloud([{ id: "new-shop", name: "New Shop" }]);

    const { onSuccess } = linkWithCode();

    expect(await screen.findByRole("heading", { name: "1 sale hasn't synced" })).toBeTruthy();
    expect(getAuthToken()).toBe("old-account-token");
    expect(onSuccess).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("heading", { name: "1 sale hasn't synced" })).toBeNull());
    expect(getAuthToken()).toBe("old-account-token");
    expect(count("SELECT COUNT(*) FROM sales")).toBe(1);
  });

  it("signs the unused token out, and only that token, when the mismatch dialog is cancelled", async () => {
    seedUnsentSale();
    serveCloud([{ id: "new-shop", name: "New Shop" }]);

    linkWithPassword();
    await screen.findByRole("heading", { name: "1 sale hasn't synced" });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    await waitFor(() => expect(signedOutTokens()).toEqual(["Bearer new-account-token"]));
    expect(getAuthToken()).toBe("old-account-token");
  });

  it("signs the unused token out after a confirmed wipe and says the code is used up", async () => {
    serveCloud([{ id: "new-shop", name: "New Shop" }]);

    linkWithCode();
    expect(await screen.findByText(/This re-link code is used up/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Wipe & Sync New Store" }));

    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith("/login?tab=setup&step=cloud"));
    expect(signedOutTokens()).toEqual(["Bearer relink-token"]);
    expect(getAuthToken()).toBeNull();
  });

  describe("when the account can't be checked against the device", () => {
    beforeEach(() => {
      cloud.storesDown = true;
    });

    it("keeps the spent code's token in memory only and links on Try again without a new code", async () => {
      seedUnsentSale();
      serveCloud([{ id: "old-shop", name: "Old Shop" }], null, undefined);

      const { onSuccess } = linkWithCode();

      expect(await screen.findByText(/Couldn't check this account against the data on this device/)).toBeTruthy();
      expect(getAuthToken()).toBe("old-account-token");
      expect(storedAnywhere("relink-token")).toBe(false);

      cloud.storesDown = false;
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));

      await waitFor(() => expect(onSuccess).toHaveBeenCalled());
      expect(getAuthToken()).toBe("relink-token");
      expect(fetchCalls("/relink-code/consume")).toHaveLength(1);
      expect(signedOutTokens()).toEqual([]);
    });

    it("signs the spent code's token out on Cancel and leaves the device's token working", async () => {
      serveCloud([{ id: "old-shop", name: "Old Shop" }], null, undefined);

      linkWithCode();
      await screen.findByText(/Couldn't check this account against the data on this device/);
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

      await waitFor(() => expect(signedOutTokens()).toEqual(["Bearer relink-token"]));
      expect(getAuthToken()).toBe("old-account-token");
    });
  });

  describe("a store this device made that has never reached the cloud", () => {
    beforeEach(() => {
      db.run("UPDATE stores SET _synced = 0 WHERE id = 'old-shop'");
      queue("stores", "old-shop");
      seedUnsentSale();
    });

    it("asks before uploading it to an account that already has stores, naming the account, store and unsent sale", async () => {
      serveCloud([{ id: "new-shop", name: "New Shop" }]);

      const { onSuccess } = linkWithPassword();

      expect(await screen.findByRole("heading", { name: /owner@new\.example/ })).toBeTruthy();
      expect(screen.getByText(/Old Shop/)).toBeTruthy();
      expect(await screen.findByText(/1 sale hasn't synced/)).toBeTruthy();
      expect(getAuthToken()).toBe("old-account-token");
      expect(storedAnywhere("new-account-token")).toBe(false);
      expect(onSuccess).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole("button", { name: "Upload to this account" }));

      await waitFor(() => expect(onSuccess).toHaveBeenCalled());
      expect(getAuthToken()).toBe("new-account-token");
      expect(signedOutTokens()).toEqual([]);
      expect(count("SELECT COUNT(*) FROM _sync_queue WHERE table_name = 'sales'")).toBe(1);
    });

    it("keeps the old token, the store and its sale on Cancel and signs the unused token out", async () => {
      serveCloud([{ id: "new-shop", name: "New Shop" }]);

      linkWithPassword();
      await screen.findByRole("button", { name: "Upload to this account" });
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

      await waitFor(() => expect(signedOutTokens()).toEqual(["Bearer new-account-token"]));
      expect(getAuthToken()).toBe("old-account-token");
      expect(count("SELECT COUNT(*) FROM stores")).toBe(1);
      expect(count("SELECT COUNT(*) FROM _sync_queue WHERE table_name = 'sales'")).toBe(1);
    });

    it("asks too when the account is staff of another store, which /stores does not list", async () => {
      serveCloud([], "elsewhere-shop");

      linkWithPassword();

      expect(await screen.findByRole("button", { name: "Upload to this account" })).toBeTruthy();
      expect(getAuthToken()).toBe("old-account-token");
    });

    it("asks before a re-link code for another account's store uploads it", async () => {
      serveCloud([{ id: "new-shop", name: "New Shop" }]);

      linkWithCode();

      expect(await screen.findByRole("button", { name: "Upload to this account" })).toBeTruthy();
      expect(getAuthToken()).toBe("old-account-token");
    });
  });
});
