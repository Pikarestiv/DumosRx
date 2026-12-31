import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import initSqlJs, { type Database } from "sql.js";

vi.mock("idb-keyval", () => ({ get: vi.fn(() => Promise.resolve(undefined)), set: vi.fn(() => Promise.resolve(undefined)) }));
vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard", useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/dashboard/sync-indicator", () => ({ SyncIndicator: () => null }));
vi.mock("@/components/dashboard/user-nav", () => ({ UserNav: () => null }));
vi.mock("@/components/pos/online-orders-button", () => ({ PendingOnlineOrdersChip: () => null }));
vi.mock("@/lib/hooks/use-feature-gate", () => ({ useFeatureGate: () => ({ currentTier: "pro" }) }));

const auth = vi.hoisted(() => ({
  current: {
    user: { id: "u-owner", role: "store_owner" } as { id: string; role: string },
    permissionGroup: null as { userId: string; permissions: string[] } | null,
    isAdmin: true,
    canManageStockBatch: true,
  },
}));
vi.mock("@/lib/context/auth-context", () => ({ useAuth: () => auth.current }));
vi.mock("@/lib/context/store-context", () => ({ useStore: () => ({ storeProfile: { id: "store-a" }, storeType: "pharmacy" }) }));

describe("Sidebar Inventory badge", () => {
  let db: Database;
  let DashboardSidebar: typeof import("@/components/dashboard/dashboard-sidebar").DashboardSidebar;

  beforeAll(async () => {
    const core = await import("@/lib/db/core");
    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    const { runSchemaMigrations, makeSqlJsAdapter } = await import("@/lib/db/schema-migrations");
    await runSchemaMigrations(makeSqlJsAdapter(db));
    core.__setDatabaseForTesting(db);
    core.setActiveStoreId("store-a");
    ({ DashboardSidebar } = await import("@/components/dashboard/dashboard-sidebar"));
  }, 30000);

  beforeEach(() => {
    db.run("DELETE FROM products; DELETE FROM stock_batches;");
    db.run("INSERT INTO products (id, name, reorder_level, store_id, _deleted) VALUES ('p1', 'Panadol', 0, 'store-a', 0), ('p2', 'Vitamin C', 0, 'store-a', 0)");
    db.run(`INSERT INTO stock_batches (id, product_id, batch_number, quantity, cost_price, expiry_date, is_active, store_id, _deleted)
      VALUES ('b1', 'p1', 'b1', 5, 10, '2020-01-01', 1, 'store-a', 0), ('b2', 'p2', 'b2', 3, 10, '2020-01-01', 1, 'store-a', 0)`);
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    auth.current = { user: { id: "u-owner", role: "store_owner" }, permissionGroup: null, isAdmin: true, canManageStockBatch: true };
  });

  let queryClient: QueryClient;
  const renderSidebar = () =>
    render(
      <QueryClientProvider client={(queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } }))}>
        <DashboardSidebar onOpenFeedback={() => {}} collapsed={false} logicalCollapsed={false} onToggleCollapse={() => {}} onMouseEnter={() => {}} onMouseLeave={() => {}} />
      </QueryClientProvider>,
    );

  it("shows the expired-stock count to someone who can open the stock rows", async () => {
    renderSidebar();
    await waitFor(() => expect(screen.getByRole("link", { name: /Inventory/ }).textContent).toContain("2"));
  });

  const stockAttentionRan = () =>
    queryClient.getQueryCache().findAll({ queryKey: ["stockAttention"] }).some((q) => q.state.dataUpdateCount > 0 || q.state.fetchStatus === "fetching");

  it("never shows a count to sales staff, whose dashboard hides the stock rows, and never reads the stock for them", () => {
    auth.current = { user: { id: "u-ada", role: "sales_staff" }, permissionGroup: { userId: "u-ada", permissions: ["process_sales", "view_inventory"] }, isAdmin: false, canManageStockBatch: false };
    renderSidebar();
    const [stockQuery] = queryClient.getQueryCache().findAll({ queryKey: ["stockAttention"] });
    expect(stockQuery.state.fetchStatus).toBe("idle");
    expect(stockAttentionRan()).toBe(false);
    expect(screen.getByRole("link", { name: /Inventory/ }).textContent).not.toMatch(/\d/);
  });

  it("counts a batch as expired once local midnight passes, with no sale or sync in between", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 29, 23, 59, 0));
    db.run("INSERT INTO products (id, name, reorder_level, store_id, _deleted) VALUES ('p3', 'Zinc', 0, 'store-a', 0)");
    db.run(`INSERT INTO stock_batches (id, product_id, batch_number, quantity, cost_price, expiry_date, is_active, store_id, _deleted)
      VALUES ('b3', 'p3', 'b3', 4, 10, '2026-12-29', 1, 'store-a', 0)`);
    renderSidebar();
    await waitFor(() => expect(screen.getByRole("link", { name: /Inventory/ }).textContent).toContain("2"));
    vi.setSystemTime(new Date(2026, 11, 30, 0, 0, 30));
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await waitFor(() => expect(screen.getByRole("link", { name: /Inventory/ }).textContent).toContain("3"));
  });

  it("reads the stock for an owner", async () => {
    renderSidebar();
    await waitFor(() => expect(stockAttentionRan()).toBe(true));
  });
});
