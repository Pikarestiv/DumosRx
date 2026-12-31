import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import React from "react";
import { render, screen, waitFor, within, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import initSqlJs, { type Database } from "sql.js";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
  del: vi.fn(() => Promise.resolve(undefined)),
}));

const state = vi.hoisted(() => ({
  user: { id: "owner", role: "store_owner" } as { id: string; role: string },
  group: null as { permissions: string[]; userId: string } | null,
  profile: {} as Record<string, unknown>,
}));

vi.mock("@/lib/context/auth-context", () => ({
  useAuth: () => ({ user: state.user, permissionGroup: state.group, isAuthenticated: true }),
}));
vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({ storeProfile: state.profile, storeType: "pharmacy", t: (s: string) => s }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/api/client", () => ({ apiClient: { getOnlineOrders: vi.fn() } }));

const STORE = "store-a";
const DAY = 86_400_000;

describe("Needs attention rows moved from the old Action Center", () => {
  let db: Database;
  let DashboardNeedsAttention: typeof import("@/components/dashboard/dashboard-needs-attention").DashboardNeedsAttention;
  let writeSetupHiddenAt: typeof import("@/lib/utils/dashboard-setup").writeSetupHiddenAt;

  beforeAll(async () => {
    const core = await import("@/lib/db/core");
    ({ DashboardNeedsAttention } = await import("@/components/dashboard/dashboard-needs-attention"));
    ({ writeSetupHiddenAt } = await import("@/lib/utils/dashboard-setup"));
    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    const { runSchemaMigrations, makeSqlJsAdapter } = await import("@/lib/db/schema-migrations");
    await runSchemaMigrations(makeSqlJsAdapter(db));
    core.__setDatabaseForTesting(db);
    core.setActiveStoreId(STORE);
  }, 30000);

  beforeEach(() => {
    db.run("DELETE FROM products; DELETE FROM stock_batches; DELETE FROM stock_movements; DELETE FROM stores; DELETE FROM _sync_state;");
    state.user = { id: "owner", role: "store_owner" };
    state.group = null;
    state.profile = { id: STORE, currency: "NGN", expiry_warning_days: 90, uppercase_display_enabled: 0, online_store_enabled: 0 };
    localStorage.clear();
  });

  afterEach(cleanup);

  const product = (id: string, name: string) =>
    db.run("INSERT INTO products (id, name, reorder_level, store_id, _deleted) VALUES (?, ?, 0, ?, 0)", [id, name, STORE]);
  const movement = (id: string, productId: string, batchId: string | null, qty: number, type: string | null, ref: string) =>
    db.run(
      "INSERT INTO stock_movements (id, stock_batch_id, product_id, movement_type, quantity, reference_type, reference_id, movement_date, _deleted) VALUES (?, ?, ?, 'sale', ?, ?, ?, '2026-12-20T10:00:00Z', 0)",
      [id, batchId, productId, qty, type, ref],
    );

  function seedOversold() {
    db.run("INSERT INTO _sync_state (store_id, table_name, last_synced_at) VALUES (?, 'stock_movements', '2026-12-20T10:00:00Z')", [STORE]);
    product("p-over", "panadol extra");
    db.run("INSERT INTO stock_batches (id, product_id, quantity, is_active, store_id, _deleted) VALUES ('b-over', 'p-over', 0, 1, ?, 0)", [STORE]);
    movement("m-over", "p-over", "b-over", -3, "sale", "s1");
  }

  function seedOwed() {
    product("p-owed", "Cement 50kg");
    db.run("INSERT INTO stock_batches (id, product_id, quantity, is_active, store_id, _deleted) VALUES ('b-owed', 'p-owed', 5, 1, ?, 0)", [STORE]);
    movement("m-owed", "p-owed", null, 2, "backorder", "s2");
  }

  function seedLicense(tier: string, daysLeft: number, isTrial: boolean) {
    const expiry = new Date(Date.now() + daysLeft * DAY).toISOString();
    db.run("INSERT INTO stores (id, name, subscription_tier, license_token, _deleted) VALUES (?, 'Shop', ?, ?, 0)", [
      STORE,
      tier,
      JSON.stringify({ tier, expiry, is_trial: isTrial }),
    ]);
  }

  function renderPanel(scope: "store" | "own" = "store") {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    render(
      <QueryClientProvider client={client}>
        <DashboardNeedsAttention scope={scope} />
      </QueryClientProvider>,
    );
  }

  const region = () => screen.findByRole("region", { name: "Needs attention" });
  const rowFor = async (title: string) => (await screen.findByText(title)).closest("a") as HTMLElement;

  it("shows an owner oversold and owed stock with links to the catalog lists that fix them", async () => {
    seedOversold();
    seedOwed();
    renderPanel();

    const oversold = await rowFor("1 item sold out");
    expect(within(oversold).getByText("Panadol Extra has stock floored at zero.")).toBeTruthy();
    expect(oversold.getAttribute("href")).toBe("/inventory/catalog?status=out_of_stock");
    const owed = await rowFor("1 product is owed to customers");
    expect(within(owed).getByText("Cement 50kg. Receive stock to settle it.")).toBeTruthy();
    expect(owed.getAttribute("href")).toBe("/inventory/catalog?status=stock_owed");
  });

  it("says oversold when the store allows selling at zero", async () => {
    seedOversold();
    state.profile = { ...state.profile, allow_sale_without_stock: 1 };
    renderPanel();
    expect(await rowFor("1 item oversold")).toBeTruthy();
  });

  it("warns about a paid plan ending within 7 days and sends a billing manager to Billing", async () => {
    seedLicense("pro", 2.5, false);
    renderPanel();
    const row = await rowFor("Your subscription ends in 3 days");
    expect(row.getAttribute("href")).toBe("/settings/billing");
  });

  it("warns about an expired paid plan, and sends an admin without billing to the account manager", async () => {
    seedLicense("pro", -1, false);
    state.user = { id: "a1", role: "admin" };
    renderPanel();
    const row = await rowFor("Your subscription has expired");
    expect(row.getAttribute("href")).toBe("/settings/help-support#contact-specialist");
  });

  it("stays quiet about a paid plan more than a week out, or a free store", async () => {
    seedLicense("pro", 8, false);
    renderPanel();
    expect(await screen.findByText("Nothing needs you right now")).toBeTruthy();
    cleanup();

    db.run("DELETE FROM stores");
    seedLicense("free", -1, false);
    renderPanel();
    expect(await screen.findByText("Nothing needs you right now")).toBeTruthy();
  });

  it("leaves a trial to Finish setting up, unless that card is hidden or cannot show it, and only in its last 3 days", async () => {
    seedLicense("pro", 2.5, true);
    renderPanel();
    expect(await screen.findByText("Nothing needs you right now")).toBeTruthy();
    cleanup();

    writeSetupHiddenAt("owner", new Date(Date.now() - DAY).toISOString());
    renderPanel();
    expect((await rowFor("Your trial ends in 3 days")).getAttribute("href")).toBe("/settings/billing");
    cleanup();

    localStorage.clear();
    state.user = { id: "a1", role: "admin" };
    renderPanel();
    expect((await rowFor("Your trial ends in 3 days")).getAttribute("href")).toBe("/settings/help-support#contact-specialist");
    cleanup();

    db.run("DELETE FROM stores");
    seedLicense("pro", 5, true);
    renderPanel();
    expect(await screen.findByText("Nothing needs you right now")).toBeTruthy();
  });

  it("shows none of them to someone who does not manage staff, nor on a cashier's To do list", async () => {
    seedOversold();
    seedOwed();
    seedLicense("pro", -1, false);
    state.user = { id: "aud", role: "auditor" };
    renderPanel();
    const panel = await region();
    await waitFor(() => expect(within(panel).getByText("Nothing needs you right now")).toBeTruthy());
    cleanup();

    state.user = { id: "owner", role: "store_owner" };
    renderPanel("own");
    await waitFor(() => expect(screen.queryByText(/sold out|owed|subscription/)).toBeNull());
    expect(screen.queryByRole("region", { name: "To do" })).toBeNull();
  });
});
