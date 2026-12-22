import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import initSqlJs, { type Database } from "sql.js";

const { toast, plan } = vi.hoisted(() => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  plan: { cap: 2 as number | null, tier: "starter" },
}));

vi.mock("idb-keyval", () => ({ get: vi.fn(() => Promise.resolve(undefined)), set: vi.fn(() => Promise.resolve(undefined)) }));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/hooks/use-media-query", () => ({ useMediaQuery: () => true }));
vi.mock("@/lib/hooks/use-permissions", () => ({ useHasPermission: () => true }));
vi.mock("@/lib/context/auth-context", () => ({ useAuth: () => ({ canManageStockBatch: true }) }));
vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({ storeProfile: { name: "Dumos", online_store_enabled: 1, uppercase_display_enabled: 0 } }),
}));
vi.mock("@/lib/hooks/use-feature-gate", () => ({
  useFeatureGate: () => ({
    storefrontEntitlements: { storefront_enabled: true, max_online_products: plan.cap },
    currentTier: plan.tier,
  }),
}));
vi.mock("@/lib/hooks/use-storefront-settings", () => ({ useStorefrontSettings: () => ({ data: undefined }) }));

import { ProductActionsMenu } from "@/components/products/product-actions-menu";

describe("Online store visibility bulk action (whole store)", () => {
  let db: Database;

  beforeAll(async () => {
    const core = await import("@/lib/db/core");
    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    const { runSchemaMigrations, makeSqlJsAdapter } = await import("@/lib/db/schema-migrations");
    await runSchemaMigrations(makeSqlJsAdapter(db));
    core.__setDatabaseForTesting(db);
    core.setActiveStoreId("store-1");
  });

  beforeEach(() => {
    db.run("DELETE FROM products; DELETE FROM _sync_queue;");
    toast.success.mockReset();
    toast.error.mockReset();
    toast.info.mockReset();
    plan.cap = 2;
    plan.tier = "starter";
  });

  function seed(id: string, showOnline: number, isControlled = 0, storeId: string | null = "store-1") {
    db.run(
      `INSERT INTO products (id, name, selling_price, show_online, is_controlled, store_id, _deleted) VALUES (?, ?, 100, ?, ?, ?, 0)`,
      [id, id, showOnline, isControlled, storeId],
    );
  }

  const listedIds = () =>
    (db.exec(`SELECT id FROM products WHERE show_online = 1 ORDER BY id`)[0]?.values ?? []).map((row) => row[0]);

  async function choose(item: RegExp, filteredProductIds?: string[]) {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
        <ProductActionsMenu onManageCategories={() => {}} onProductsChanged={() => {}} filteredProductIds={filteredProductIds} />
      </QueryClientProvider>,
    );
    fireEvent.pointerDown(screen.getByRole("button", { name: /product actions/i }), { button: 0, ctrlKey: false, pointerType: "mouse" });
    const trigger = screen.getByRole("menuitem", { name: /^online store visibility$/i });
    fireEvent.pointerMove(trigger, { pointerType: "mouse" });
    fireEvent.click(trigger);
    fireEvent.click(await screen.findByRole("menuitem", { name: item }));
  }

  it("names the cap and the controlled skips, then reports listed and skipped counts", async () => {
    ["a", "b", "c", "d"].forEach((id) => seed(id, 0));
    seed("tramadol", 0, 1);

    await choose(/^list all products on online store$/i);

    const dialog = await screen.findByRole("alertdialog", { name: "List all 4 products on your online store?" });
    expect(dialog.textContent).toContain("Your Starter plan lists up to 2, so the first 2 will be listed and the rest skipped.");
    expect(dialog.textContent).toContain("1 controlled substance will be skipped: they can't be sold online.");

    fireEvent.click(screen.getByRole("button", { name: /^list all$/i }));

    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(
        "2 products listed, 3 skipped: your Starter plan lists up to 2; 1 is a controlled substance, which can't be sold online.",
      ),
    );
    expect(listedIds()).toHaveLength(2);
    expect(listedIds()).not.toContain("tramadol");
  });

  it("omits the cap sentence when the plan is uncapped and lists the whole store despite an active filter", async () => {
    plan.cap = null;
    plan.tier = "enterprise";
    ["a", "b", "c"].forEach((id) => seed(id, 0));
    seed("other-branch", 0, 0, "store-2");

    await choose(/^list all products on online store$/i, ["a"]);

    const dialog = await screen.findByRole("alertdialog", { name: "List all 3 products on your online store?" });
    expect(dialog.textContent).not.toMatch(/plan lists up to/);
    expect(screen.queryByText(/filter active/i)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /^list all$/i }));

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("3 products listed on your online store"));
    expect(listedIds()).toEqual(["a", "b", "c"]);
  });

  it("names how many listed products a removal takes off and removes them all", async () => {
    seed("a", 1);
    seed("b", 1);
    seed("c", 0);

    await choose(/^remove all products from online store$/i, ["a"]);

    expect(await screen.findByRole("alertdialog", { name: "Remove all 2 products from your online store?" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^remove all$/i }));

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("2 products removed from your online store"));
    expect(listedIds()).toEqual([]);
  });

  it("refuses up front when the plan's listing is already full", async () => {
    seed("a", 1);
    seed("b", 1);
    seed("c", 0);

    await choose(/^list all products on online store$/i);

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Your Starter plan lists up to 2 products online. Turn another product off or upgrade to Pro."),
    );
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("also removes legacy store-less products, which the public storefront still lists", async () => {
    seed("a", 1);
    seed("legacy", 1, 0, null);

    await choose(/^remove all products from online store$/i);

    expect(await screen.findByRole("alertdialog", { name: "Remove all 2 products from your online store?" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^remove all$/i }));

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("2 products removed from your online store"));
    expect(listedIds()).toEqual([]);
  });

  it("lists legacy store-less products too, and keeps another store's products out", async () => {
    plan.cap = null;
    plan.tier = "enterprise";
    seed("a", 0);
    seed("legacy", 0, 0, null);
    seed("other-branch", 0, 0, "store-2");

    await choose(/^list all products on online store$/i);

    expect(await screen.findByRole("alertdialog", { name: "List all 2 products on your online store?" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^list all$/i }));

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("2 products listed on your online store"));
    expect(listedIds()).toEqual(["a", "legacy"]);
  });

  it("lists products in a stable name order when the cap cuts the list", async () => {
    ["d", "b", "a", "c"].forEach((id) => seed(id, 0));

    await choose(/^list all products on online store$/i);
    await screen.findByRole("alertdialog");
    fireEvent.click(screen.getByRole("button", { name: /^list all$/i }));

    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(listedIds()).toEqual(["a", "b"]);
  });
});
