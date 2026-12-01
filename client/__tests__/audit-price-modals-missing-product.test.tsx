import { describe, it, expect, vi, beforeAll } from "vitest";
import initSqlJs from "sql.js";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuditPriceModals } from "@/components/stock-batch/audit-price-modals";
import type { ProductWithDetails } from "@/lib/types/product";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));
vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({
    t: (k: string) => k,
    storeType: "pharmacy",
    storeProfile: { id: "store-a", currency: "NGN", uppercase_display_enabled: 0 },
    activeStoreId: "store-a",
  }),
}));
vi.mock("@/lib/hooks/use-feature-gate", () => ({
  useFeatureGate: () => ({
    canUseEcommerce: true,
    withRestriction: <T extends (...args: never[]) => unknown>(fn: T) => fn,
    getUpgradeMessage: () => "",
  }),
}));
vi.mock("@/lib/hooks/use-online-listing-cap", () => ({
  useOnlineListingCap: () => ({ cap: null, count: 0, tier: "Growth" }),
}));
vi.mock("@/lib/db/queries/inventory", () => ({
  getStockBatchesForProductDetails: () => Promise.resolve([]),
}));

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
if (!globalThis.ResizeObserver) {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
}

function renderModals(rawProducts: ProductWithDetails[]) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
      <AuditPriceModals
        costProductId={null}
        onCloseCostModal={vi.fn()}
        sellingProductId="p-1"
        onCloseSellingModal={vi.fn()}
        onSwitchCostToSelling={vi.fn()}
        rawProducts={rawProducts}
        canViewCost
        canEditCost
      />
    </QueryClientProvider>,
  );
}

describe("AuditPriceModals without the product's catalog record", () => {
  beforeAll(async () => {
    const core = await import("@/lib/db/core");
    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    const db = new SQL.Database();
    db.run(SCHEMA_SQL);
    core.__setDatabaseForTesting(db);
    core.setActiveStoreId("store-a");
  });

  it("does not open the product editor on a blank model that would overwrite master data", () => {
    renderModals([]);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByLabelText(/Selling Price/i)).toBeNull();
  });
});
