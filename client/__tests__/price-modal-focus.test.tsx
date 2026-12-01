import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import initSqlJs, { type Database } from "sql.js";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Product } from "@/components/products/types";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));

vi.mock("@/hooks/use-media-query", () => ({
  useMediaQuery: () => true,
}));

vi.mock("@/lib/hooks/use-hydrated", () => ({
  useHydrated: () => true,
}));

vi.mock("@/lib/hooks/use-feature-gate", () => ({
  useFeatureGate: () => ({
    withRestriction: <T extends (...args: never[]) => unknown>(fn: T) => fn,
  }),
}));

vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({
    storeType: "pharmacy",
    storeProfile: {
      id: "s1",
      currency: "NGN",
      uppercase_display_enabled: 0,
      show_retail_suggestions: 0,
      subscription_tier: "pro",
    },
    t: (k: string) => k,
  }),
}));

vi.mock("@/lib/hooks/use-correct-batch-cost-mutation", () => ({
  useCorrectBatchCostMutation: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

vi.mock("@/lib/hooks/use-correct-batch-details-mutation", () => ({
  useCorrectBatchDetailsMutation: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
}

const sampleProduct: Product = {
  id: "p1",
  name: "Paracetamol 500mg",
  genericName: "Paracetamol",
  category: "Analgesics",
  categoryId: "cat-1",
  categoryName: "Analgesics",
  nafdacNumber: "",
  strength: "500mg",
  dosageForm: "Tablet",
  manufacturer: "Emzor",
  costPrice: 800,
  sellingPrice: 1200,
  stockQuantity: 30,
  reorderLevel: 10,
  expiryDate: "2027-12-31",
  batchNumber: "LOT-1",
  barcode: "1234567890",
  baseUnit: "Pack",
  bulkUnit: "",
  unitsPerBulk: 1,
  status: "active",
  showOnline: false,
  requiresPrescription: false,
  isControlled: false,
};

describe("Price modal pencil auto-focus", () => {
  let db: Database;
  let AddProductDialog: typeof import("@/components/products/add-product-dialog").AddProductDialog;
  let CostBreakdownDialog: typeof import("@/components/products/batch-cost/cost-breakdown-dialog").CostBreakdownDialog;

  beforeAll(async () => {
    const core = await import("@/lib/db/core");
    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const { runSchemaMigrations, makeSqlJsAdapter } = await import("@/lib/db/schema-migrations");
    const SQL = await initSqlJs({
      locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm"),
    });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    await runSchemaMigrations(makeSqlJsAdapter(db));
    core.__setDatabaseForTesting(db);
    core.setActiveStoreId("s1");

    ({ AddProductDialog } = await import("@/components/products/add-product-dialog"));
    ({ CostBreakdownDialog } = await import("@/components/products/batch-cost/cost-breakdown-dialog"));
  });

  beforeEach(() => {
    cleanup();
  });

  it("focuses the Selling Price input when AddProductDialog opens with initialFocusField='sellingPrice'", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <AddProductDialog
          open
          onOpenChange={vi.fn()}
          onAddProduct={vi.fn()}
          editingProduct={sampleProduct}
          initialFocusField="sellingPrice"
        />
      </QueryClientProvider>,
    );

    const sellingInput = await screen.findByLabelText(/Selling Price/i);
    await waitFor(() => expect(document.activeElement).toBe(sellingInput));
  });

  it("focuses New cost price input on open and when clicking a batch edit pencil in CostBreakdownDialog", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <CostBreakdownDialog
          open
          onOpenChange={vi.fn()}
          productName="Paracetamol 500mg"
          batches={[
            {
              id: "b1",
              product_id: "p1",
              batch_number: "LOT-A",
              quantity: 10,
              cost_price: 750,
              created_at: "2026-10-01T10:00:00Z",
            },
            {
              id: "b2",
              product_id: "p1",
              batch_number: "LOT-B",
              quantity: 20,
              cost_price: 825,
              created_at: "2026-11-01T10:00:00Z",
            },
          ]}
          sellingPrice={1200}
          formatPrice={(n) => `₦${n}`}
          canEdit
          canViewCost
          canSeeQuantities
          initialEditBatchId="b2"
        />
      </QueryClientProvider>,
    );

    const costInputB = await screen.findByLabelText("New cost price");
    await waitFor(() => expect(document.activeElement).toBe(costInputB));
    expect((costInputB as HTMLInputElement).value).toBe("825");

    fireEvent.click(screen.getByRole("button", { name: "Edit batch LOT-A" }));
    const costInputA = await screen.findByLabelText("New cost price");
    await waitFor(() => expect(document.activeElement).toBe(costInputA));
    expect((costInputA as HTMLInputElement).value).toBe("750");
  });
});
