import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import initSqlJs, { type Database } from "sql.js";
import React from "react";

const BASE = "https://api.test/api/v1";

vi.mock("@sentry/nextjs", () => ({ setUser: vi.fn(), setTag: vi.fn() }));

vi.mock("@/lib/api/client", () => ({
  apiClient: { login: vi.fn(), setToken: vi.fn(), getBaseURL: () => "https://api.test/api/v1" },
}));

vi.mock("@/lib/db/sync-engine", () => ({
  sync: vi.fn(() => Promise.resolve({ success: true })),
  isSyncing: vi.fn(() => false),
}));

vi.mock("@/lib/query-client", () => ({
  queryClient: {
    cancelQueries: vi.fn(async () => {}),
    clear: vi.fn(),
    invalidateQueries: vi.fn(async () => {}),
  },
}));

vi.mock("@/lib/db", () => ({ isTauri: vi.fn(() => false) }));
vi.mock("@/lib/api/token-manager", () => ({ getToken: vi.fn(() => null) }));
vi.mock("@/lib/native/widget-bridge", () => ({ mirrorAuthToken: vi.fn() }));
vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));

type Route = { status: number; body?: unknown };

describe("owner PIN reset with email and password", () => {
  let db: Database;
  let core: typeof import("@/lib/db/core");
  let pinHash: typeof import("@/lib/utils/pin-hash");
  let lockout: typeof import("@/lib/utils/login-lockout");
  let reset: typeof import("@/lib/hooks/use-pin-reset");
  let auth: typeof import("@/lib/context/auth-context");
  let apiClient: typeof import("@/lib/api/client").apiClient;
  let fetchMock: ReturnType<typeof vi.fn>;
  let routes: Record<string, Route>;

  const owner = {
    id: "owner-1",
    first_name: "Ada",
    last_name: "Obi",
    username: "ada",
    role: "store_owner",
    last_login: new Date().toISOString(),
  };

  beforeAll(async () => {
    core = await import("@/lib/db/core");
    pinHash = await import("@/lib/utils/pin-hash");
    lockout = await import("@/lib/utils/login-lockout");
    reset = await import("@/lib/hooks/use-pin-reset");
    auth = await import("@/lib/context/auth-context");
    apiClient = (await import("@/lib/api/client")).apiClient;

    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    core.__setDatabaseForTesting(db);
  });

  beforeEach(() => {
    db.run(`DELETE FROM users; DELETE FROM sales; DELETE FROM audit_logs; DELETE FROM _sync_queue; DELETE FROM feedback;`);
    localStorage.clear();
    sessionStorage.clear();
    core.setCurrentUser(null);
    core.setActiveStoreId(null);
    vi.mocked(apiClient.setToken).mockClear();

    db.run(
      `INSERT INTO users (id, first_name, last_name, username, email, pin, role, is_active, _deleted, _version)
       VALUES ('owner-1', 'Ada', 'Obi', 'ada', 'ada@shop.ng', ?, 'store_owner', 1, 0, 3)`,
      [pinHash.hashPin("1111")],
    );
    db.run(
      `INSERT INTO sales (id, transaction_number, subtotal, total_amount, _synced)
       VALUES ('sale-1', 'TXN-1', 5000, 5000, 0)`,
    );
    db.run(
      `INSERT INTO _sync_queue (table_name, record_id, operation, payload, created_at) VALUES ('sales', 'sale-1', 'INSERT', '{}', '2026-12-29T10:00:00.000Z')`,
    );
    localStorage.setItem("auth_token", "device-token");

    routes = {
      "/login": { status: 200, body: { token: "temp-token", user: { id: "owner-1" } } },
      "/profile/set-pin": { status: 200, body: { message: "PIN updated successfully" } },
      "/logout": { status: 200, body: {} },
    };
    fetchMock = vi.fn((url: string) => {
      const route = routes[url.replace(BASE, "")];
      return Promise.resolve(new Response(JSON.stringify(route.body ?? {}), { status: route.status }));
    });
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function renderReset() {
    const wrapper = ({ children }: { children: React.ReactNode }) =>
      React.createElement(auth.AuthProvider, null, children);
    return renderHook(() => ({ reset: reset.usePinReset(owner), auth: auth.useAuth() }), { wrapper });
  }

  const storedPin = () => String(db.exec("SELECT pin FROM users WHERE id = 'owner-1'")[0].values[0][0]);
  const callsTo = (endpoint: string) =>
    fetchMock.mock.calls.filter(([url]) => url === `${BASE}${endpoint}`);
  const auditRows = () =>
    db.exec("SELECT action, details FROM audit_logs WHERE action = 'PIN_RESET'")[0]?.values ?? [];

  it("resets the PIN, signs the owner in and leaves the device's link and unsent sales alone", async () => {
    for (let i = 0; i < 6; i++) lockout.recordLoginFailure("ada");
    const { result } = renderReset();

    let outcome: Awaited<ReturnType<typeof result.current.reset.resetPin>> | undefined;
    await act(async () => {
      outcome = await result.current.reset.resetPin("ada@shop.ng", "s3cret-pass", "4826");
    });

    expect(outcome).toEqual({ ok: true, signedIn: true });
    expect(result.current.auth.user?.id).toBe("owner-1");
    expect(pinHash.pinMatches("4826", storedPin())).toBe(true);
    expect(pinHash.pinMatches("1111", storedPin())).toBe(false);
    expect(lockout.checkLoginLockout("ada").locked).toBe(false);

    const [, setPinInit] = callsTo("/profile/set-pin")[0];
    expect(JSON.parse(setPinInit.body)).toEqual({ pin: "4826" });
    expect(setPinInit.headers.Authorization).toBe("Bearer temp-token");
    expect(callsTo("/logout")[0][1].headers.Authorization).toBe("Bearer temp-token");
    expect(JSON.parse(callsTo("/login")[0][1].body).device_id).toBeUndefined();

    expect(localStorage.getItem("auth_token")).toBe("device-token");
    expect(apiClient.setToken).not.toHaveBeenCalled();
    expect(db.exec("SELECT COUNT(*) FROM sales WHERE _synced = 0")[0].values[0][0]).toBe(1);
    expect(db.exec("SELECT COUNT(*) FROM _sync_queue WHERE table_name = 'sales'")[0].values[0][0]).toBe(1);
    expect(db.exec("SELECT COUNT(*) FROM _sync_queue WHERE table_name = 'users'")[0].values[0][0]).toBe(0);
    expect(db.exec("SELECT _version FROM users WHERE id = 'owner-1'")[0].values[0][0]).toBe(3);

    const rows = auditRows();
    expect(rows).toHaveLength(1);
    expect(String(rows[0][1])).not.toContain("4826");
    expect(String(rows[0][1])).not.toContain("s3cret-pass");
    expect(JSON.stringify({ ...localStorage })).not.toContain("s3cret-pass");
  });

  it("changes nothing when the login belongs to a different DumosRx account", async () => {
    routes["/login"] = { status: 200, body: { token: "other-token", user: { id: "someone-else" } } };
    const { result } = renderReset();

    let outcome: Awaited<ReturnType<typeof result.current.reset.resetPin>> | undefined;
    await act(async () => {
      outcome = await result.current.reset.resetPin("other@shop.ng", "password", "4826");
    });

    expect(outcome).toEqual({ ok: false, message: "That login isn't for Ada" });
    expect(callsTo("/profile/set-pin")).toHaveLength(0);
    expect(callsTo("/logout")[0][1].headers.Authorization).toBe("Bearer other-token");
    expect(pinHash.pinMatches("1111", storedPin())).toBe(true);
    expect(result.current.auth.user).toBeNull();
    expect(auditRows()).toHaveLength(0);
  });

  it("keeps the local PIN when the server refuses to save the new one", async () => {
    routes["/profile/set-pin"] = { status: 500 };
    const { result } = renderReset();

    let outcome: Awaited<ReturnType<typeof result.current.reset.resetPin>> | undefined;
    await act(async () => {
      outcome = await result.current.reset.resetPin("ada@shop.ng", "password", "4826");
    });

    expect(outcome).toEqual({ ok: false, message: "Your PIN wasn't changed. Please try again." });
    expect(pinHash.pinMatches("1111", storedPin())).toBe(true);
    expect(callsTo("/logout")).toHaveLength(1);
    expect(result.current.auth.user).toBeNull();
  });

  it("counts wrong passwords separately from the PIN lockout and stops asking the server once locked", async () => {
    routes["/login"] = { status: 422, body: { errors: { email: ["Invalid credentials."] } } };
    const { result } = renderReset();

    for (let i = 0; i < 5; i++) {
      await act(async () => {
        await result.current.reset.resetPin("ada@shop.ng", "wrong", "4826");
      });
    }
    expect(callsTo("/login")).toHaveLength(5);

    let outcome: Awaited<ReturnType<typeof result.current.reset.resetPin>> | undefined;
    await act(async () => {
      outcome = await result.current.reset.resetPin("ada@shop.ng", "wrong", "4826");
    });

    expect(outcome).toMatchObject({ ok: false, message: expect.stringMatching(/^Too many wrong passwords/) });
    expect(callsTo("/login")).toHaveLength(5);
    expect(lockout.checkLoginLockout("ada").locked).toBe(false);
    expect(pinHash.pinMatches("1111", storedPin())).toBe(true);
  });

  it("tells an offline owner to connect instead of asking an admin", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const { result } = renderReset();

    let outcome: Awaited<ReturnType<typeof result.current.reset.resetPin>> | undefined;
    await act(async () => {
      outcome = await result.current.reset.resetPin("ada@shop.ng", "password", "4826");
    });

    expect(outcome).toEqual({ ok: false, message: "Connect to the internet to reset your PIN." });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("treats a network failure as offline and leaves the PIN alone", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const { result } = renderReset();

    let outcome: Awaited<ReturnType<typeof result.current.reset.resetPin>> | undefined;
    await act(async () => {
      outcome = await result.current.reset.resetPin("ada@shop.ng", "password", "4826");
    });

    expect(outcome).toEqual({ ok: false, message: "Connect to the internet to reset your PIN." });
    expect(pinHash.pinMatches("1111", storedPin())).toBe(true);
  });

  it("retries a failed sign-out once and leaves the reset in place", async () => {
    routes["/logout"] = { status: 500 };
    fetchMock.mockImplementation((url: string) => {
      const endpoint = url.replace(BASE, "");
      if (endpoint === "/logout" && callsTo("/logout").length === 2) return Promise.resolve(new Response("{}", { status: 200 }));
      const route = routes[endpoint] ?? { status: 200 };
      return Promise.resolve(new Response(JSON.stringify(route.body ?? {}), { status: route.status }));
    });
    const { result } = renderReset();

    let outcome: Awaited<ReturnType<typeof result.current.reset.resetPin>> | undefined;
    await act(async () => {
      outcome = await result.current.reset.resetPin("ada@shop.ng", "s3cret-pass", "4826");
    });

    expect(outcome).toEqual({ ok: true, signedIn: true });
    await waitFor(() => expect(callsTo("/logout")).toHaveLength(2));
    expect(db.exec("SELECT COUNT(*) FROM feedback")[0].values[0][0]).toBe(0);
  });

  it("finishes the reset while a slow sign-out is still waiting on the server", async () => {
    let finishLogout: (response: Response) => void = () => {};
    fetchMock.mockImplementation((url: string) => {
      const endpoint = url.replace(BASE, "");
      if (endpoint === "/logout") return new Promise<Response>((resolve) => (finishLogout = resolve));
      const route = routes[endpoint];
      return Promise.resolve(new Response(JSON.stringify(route.body ?? {}), { status: route.status }));
    });
    const { result } = renderReset();

    let outcome: Awaited<ReturnType<typeof result.current.reset.resetPin>> | undefined;
    await act(async () => {
      outcome = await result.current.reset.resetPin("ada@shop.ng", "s3cret-pass", "4826");
    });

    expect(outcome).toEqual({ ok: true, signedIn: true });
    expect(pinHash.pinMatches("4826", storedPin())).toBe(true);
    expect(callsTo("/logout")).toHaveLength(1);
    expect(callsTo("/logout")[0][1].headers.Authorization).toBe("Bearer temp-token");

    await act(() => Promise.resolve(finishLogout(new Response("{}", { status: 200 }))));
    expect(callsTo("/logout")).toHaveLength(1);
    expect(db.exec("SELECT COUNT(*) FROM feedback")[0].values[0][0]).toBe(0);
  });

  it("reports a sign-out that fails twice without the token or password", async () => {
    routes["/logout"] = { status: 500 };
    const { result } = renderReset();

    let outcome: Awaited<ReturnType<typeof result.current.reset.resetPin>> | undefined;
    await act(async () => {
      outcome = await result.current.reset.resetPin("ada@shop.ng", "s3cret-pass", "4826");
    });

    expect(outcome).toEqual({ ok: true, signedIn: true });
    const reports = () => db.exec("SELECT content FROM feedback WHERE type = 'bug'")[0]?.values ?? [];
    await waitFor(() => expect(reports()).toHaveLength(1));
    expect(callsTo("/logout")).toHaveLength(2);
    expect(String(reports()[0][0])).toContain("PIN reset sign-in was not signed out");
    expect(String(reports()[0][0])).not.toContain("temp-token");
    expect(String(reports()[0][0])).not.toContain("s3cret-pass");
  });
});
