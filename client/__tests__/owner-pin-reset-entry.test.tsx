import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import initSqlJs, { type Database } from "sql.js";
import React from "react";
import { drainInputOtpSyncTimeouts } from "./helpers/input-otp-timers";

drainInputOtpSyncTimeouts();

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
(globalThis as unknown as { ResizeObserver: typeof ResizeObserverStub }).ResizeObserver = ResizeObserverStub;

vi.mock("framer-motion", () => ({
  motion: new Proxy(
    {},
    {
      get: () => (props: Record<string, unknown>) => {
        const { children, ...rest } = props;
        const domProps = Object.fromEntries(
          Object.entries(rest).filter(([key]) => !["animate", "initial", "exit", "transition"].includes(key)),
        );
        return <div {...domProps}>{children as React.ReactNode}</div>;
      },
    },
  ),
}));

vi.mock("@/lib/hooks/use-is-touch-device", () => ({ useIsTouchDevice: () => false }));
vi.mock("@sentry/nextjs", () => ({ setUser: vi.fn(), setTag: vi.fn() }));
vi.mock("@/lib/api/client", () => ({
  apiClient: { login: vi.fn(), setToken: vi.fn(), getBaseURL: () => "https://api.test/api/v1" },
}));
vi.mock("@/lib/db/sync-engine", () => ({
  sync: vi.fn(() => Promise.resolve({ success: true })),
  isSyncing: vi.fn(() => false),
}));
vi.mock("@/lib/query-client", () => ({
  queryClient: { cancelQueries: vi.fn(async () => {}), clear: vi.fn(), invalidateQueries: vi.fn(async () => {}) },
}));
vi.mock("@/lib/db", () => ({ isTauri: vi.fn(() => false) }));
vi.mock("@/lib/api/token-manager", () => ({ getToken: vi.fn(() => null) }));
vi.mock("@/lib/native/widget-bridge", () => ({ mirrorAuthToken: vi.fn() }));
vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));

const profile = (role: string) => ({
  id: "owner-1",
  first_name: "Ada",
  last_name: "Obi",
  username: "ada",
  role,
  last_login: new Date().toISOString(),
});

describe("Forgot PIN on the lock screen", () => {
  let db: Database;
  let core: typeof import("@/lib/db/core");
  let pinHash: typeof import("@/lib/utils/pin-hash");
  let PinEntry: typeof import("@/components/auth/pin-entry").PinEntry;
  let AuthProvider: typeof import("@/lib/context/auth-context").AuthProvider;

  beforeAll(async () => {
    core = await import("@/lib/db/core");
    pinHash = await import("@/lib/utils/pin-hash");
    PinEntry = (await import("@/components/auth/pin-entry")).PinEntry;
    AuthProvider = (await import("@/lib/context/auth-context")).AuthProvider;
    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    core.__setDatabaseForTesting(db);
  });

  beforeEach(() => {
    db.run(`DELETE FROM users; DELETE FROM audit_logs;`);
    localStorage.clear();
    sessionStorage.clear();
    core.setCurrentUser(null);
    db.run(
      `INSERT INTO users (id, first_name, last_name, username, pin, role, is_active, _deleted)
       VALUES ('owner-1', 'Ada', 'Obi', 'ada', ?, 'store_owner', 1, 0)`,
      [pinHash.hashPin("1111")],
    );
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) =>
        Promise.resolve(
          new Response(
            JSON.stringify(url.endsWith("/login") ? { token: "temp-token", user: { id: "owner-1" } } : {}),
            { status: 200 },
          ),
        ),
      ),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function renderPinEntry(role: string, onPinReset = vi.fn(), lockoutRemainingMs: number | null = null) {
    const noop = () => {};
    render(
      <AuthProvider>
        <PinEntry
          selectedUser={profile(role)}
          pin=""
          setPin={noop}
          isLoading={false}
          hasError={false}
          lockoutRemainingMs={lockoutRemainingMs}
          handleLogin={noop}
          onAutoSubmit={noop}
          onBack={noop}
          onPinReset={onPinReset}
        />
      </AuthProvider>,
    );
    return onPinReset;
  }

  it("lets a locked-out owner reset the PIN with email and password and signs them in", async () => {
    const onPinReset = renderPinEntry("store_owner", vi.fn(), 90_000);

    fireEvent.click(screen.getByRole("button", { name: "Forgot PIN?" }));
    expect(await screen.findByRole("heading", { name: "Reset your PIN" })).toBeTruthy();
    expect(screen.getByText("Sign in with your DumosRx email and password.")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "ada@shop.ng" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "s3cret-pass" } });
    fireEvent.change(screen.getByLabelText("New PIN"), { target: { value: "48a26" } });
    fireEvent.change(screen.getByLabelText("Enter it again"), { target: { value: "4826" } });
    fireEvent.click(screen.getByRole("button", { name: "Save new PIN" }));

    await waitFor(() => expect(onPinReset).toHaveBeenCalledTimes(1));
    const stored = String(db.exec("SELECT pin FROM users WHERE id = 'owner-1'")[0].values[0][0]);
    expect(pinHash.pinMatches("4826", stored)).toBe(true);
  });

  it("refuses two PINs that don't match without contacting the server", async () => {
    renderPinEntry("store_owner");
    fireEvent.click(screen.getByRole("button", { name: "Forgot PIN?" }));

    fireEvent.change(await screen.findByLabelText("Email"), { target: { value: "ada@shop.ng" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "s3cret-pass" } });
    fireEvent.change(screen.getByLabelText("New PIN"), { target: { value: "4826" } });
    fireEvent.change(screen.getByLabelText("Enter it again"), { target: { value: "4827" } });
    fireEvent.click(screen.getByRole("button", { name: "Save new PIN" }));

    expect((await screen.findByRole("alert")).textContent).toBe("The two PINs don't match.");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("tells an offline owner to connect, not to ask an admin", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    renderPinEntry("store_owner");

    fireEvent.click(screen.getByRole("button", { name: "Forgot PIN?" }));

    expect((await screen.findByRole("alert")).textContent).toBe("Connect to the internet to reset your PIN.");
    expect(screen.queryByText(/ask an admin/i)).toBeNull();
    expect((screen.getByRole("button", { name: "Save new PIN" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("keeps the ask-an-admin help for staff", async () => {
    renderPinEntry("sales_staff");

    fireEvent.click(screen.getByRole("button", { name: "Forgot PIN?" }));

    expect(await screen.findByText(/Ask an admin/)).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Reset your PIN" })).toBeNull();
  });
});
