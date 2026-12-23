import { describe, it, expect, vi, afterEach, beforeAll } from "vitest";
import initSqlJs from "sql.js";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { DataSettings } from "../components/settings/data-settings";

if (!window.matchMedia) {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

vi.mock("@/lib/hooks/use-feature-gate", () => ({
  useFeatureGate: () => ({
    canCloudSync: true,
    minimumSyncIntervalMinutes: 15,
    withRestriction: (fn: () => void) => fn,
    getUpgradeMessage: () => "",
  }),
}));

vi.mock("@/lib/context/store-context", () => ({ useStore: () => ({ storeProfile: null }) }));
vi.mock("@/lib/context/auth-context", () => ({ useAuth: () => ({ isImpersonating: false, user: null, permissionGroup: null }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

vi.mock("@/components/ui/server-selector", () => ({
  ServerSelector: () => <button>Server Config</button>,
}));

const renderSettings = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
      <DataSettings {...baseProps} />
    </QueryClientProvider>,
  );

const baseProps = {
  isCloudLinked: false,
  handleSync: vi.fn(),
  handleForceFullResync: vi.fn(),
  setIsCloudLinkOpen: vi.fn(),
  handleDownloadBackup: vi.fn(),
  handleRestoreBackup: vi.fn(),
  handleRestoreBackupTauri: vi.fn(),
  isTauri: false,
  autoSyncEnabled: false,
  setAutoSyncEnabled: vi.fn(),
  autoSyncInterval: "15",
  setAutoSyncInterval: vi.fn(),
  handleSaveAutoSyncSettings: vi.fn(),
};

// Settings > Data is the only place to repoint the API server once signed in:
// Rationale: docs/CLIENT_COMMENTS.md#block-__tests__-data-settings-dev-server-selector-test-tsx-L47
describe("DataSettings dev-only API server control", () => {
  beforeAll(async () => {
    const core = await import("@/lib/db/core");
    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    const db = new SQL.Database();
    db.run(SCHEMA_SQL);
    core.__setDatabaseForTesting(db);
  });

  const originalEnv = process.env.NODE_ENV;

  afterEach(() => {
    vi.stubEnv("NODE_ENV", originalEnv ?? "test");
  });

  it("shows the API server control outside production", () => {
    vi.stubEnv("NODE_ENV", "development");

    renderSettings();

    expect(screen.getByText("Developer")).toBeTruthy();
    expect(screen.getByText("API Server")).toBeTruthy();
    expect(screen.getByText("Server Config")).toBeTruthy();
  });

  it("hides the API server control in a production build", () => {
    vi.stubEnv("NODE_ENV", "production");

    renderSettings();

    expect(screen.queryByText("Developer")).toBeNull();
    expect(screen.queryByText("API Server")).toBeNull();
  });
});
