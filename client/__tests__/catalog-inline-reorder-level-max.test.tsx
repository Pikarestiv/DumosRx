import { describe, it, expect, vi, beforeEach } from "vitest";
import { render } from "@testing-library/react";
import React from "react";
import type { Product } from "@/components/products/types";
import type { CatalogRowProps } from "@/components/products/catalog-row";

const hasPermission = vi.fn((_key: string) => true);
const onProductUpdated = vi.fn();

vi.mock("@/lib/hooks/use-permissions", () => ({
  useHasPermission: (key: string) => hasPermission(key),
}));

const capturedProps: CatalogRowProps[] = [];

vi.mock("@/components/products/catalog-row", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/components/products/catalog-row")>();
  return {
    ...actual,
    CatalogRow: (props: CatalogRowProps) => {
      capturedProps.push(props);
      return <div data-testid="catalog-row">{props.product.name}</div>;
    },
  };
});

vi.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: ({
    count,
    estimateSize,
  }: {
    count: number;
    estimateSize: () => number;
  }) => ({
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({
        key: index,
        index,
        start: index * estimateSize(),
        size: estimateSize(),
      })),
    getTotalSize: () => count * estimateSize(),
    measureElement: () => {},
  }),
}));

const quickEdit = vi.fn().mockResolvedValue(undefined);
const toastError = vi.fn();

vi.mock("sonner", () => ({ toast: { error: (message: string) => toastError(message), success: vi.fn() } }));

vi.mock("@/lib/hooks/use-product-quick-edit-mutation", () => ({
  useQuickEditProductMutation: () => ({
    mutateAsync: quickEdit,
    isPending: false,
  }),
}));
vi.mock("@/lib/hooks/use-stock-audit-mutation", () => ({
  useSubmitStockAuditMutation: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
  }),
}));

vi.mock("@tanstack/react-query", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-query")>()),
  useQuery: () => ({ data: [{ name: "Painkillers" }] }),
}));

vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({
    storeType: "pharmacy",
    storeProfile: { uppercase_display_enabled: 1 },
  }),
}));
vi.mock("@/lib/context/auth-context", () => ({
  useAuth: () => ({
    canManageStockBatch: true,
    isAdmin: true,
    user: { id: "u1" },
  }),
}));
vi.mock("@/lib/hooks/use-has-touch-capability", () => ({
  useHasTouchCapability: () => false,
}));
vi.mock("@/hooks/use-media-query", () => ({ useMediaQuery: () => true }));
vi.mock("@/lib/hooks/use-uppercase-display", () => ({
  useUppercaseDisplayClass: () => "capitalize",
  useUppercaseDisplay: () => false,
  capitalizeWords: (s: string) => s,
}));
vi.mock("@/components/pos/request-item-dialog", () => ({
  RequestItemDialog: () => null,
}));

vi.mock("@/components/products/product-delete-dialog", () => ({
  ProductDeleteDialog: () => null,
}));

vi.mock("@/components/stock-batch/barcode-print-dialog", () => ({
  BarcodePrintDialog: () => null,
}));

import { CatalogList } from "@/components/products/catalog-list";

const products: Product[] = [
  {
    id: "p1",
    name: "Panadol",
    category: "Painkillers",
    costPrice: 50,
    sellingPrice: 100,
    stockQuantity: 12,
    reorderLevel: 5,
    maxStockLevel: 10,
    baseUnit: "unit",
  } as Product,
];

function renderList() {
  render(
    <CatalogList
      filteredProducts={products}
      totalCount={1}
      isFuzzyFallback={false}
      formatCurrency={(n: number) => `N${n}`}
      onSelectProduct={vi.fn()}
      onEditProduct={vi.fn()}
      sortKey={null}
      sortDirection="asc"
      onToggleSort={vi.fn()}
      onProductUpdated={onProductUpdated}
    />,
  );
  return capturedProps[capturedProps.length - 1];
}


describe("Catalog inline restock point edit", () => {
  beforeEach(() => {
    capturedProps.length = 0;
    quickEdit.mockClear();
    toastError.mockClear();
    onProductUpdated.mockClear();
  });

  it("refuses a restock point above the product's maximum and saves nothing", () => {
    const props = renderList();

    props.onSaveReorderLevel(products[0], 20);

    expect(toastError).toHaveBeenCalledWith("The restock point can't be above this product's maximum stock (10).");
    expect(quickEdit).not.toHaveBeenCalled();
    expect(onProductUpdated).not.toHaveBeenCalled();
  });

  it("saves a restock point at or below the maximum", async () => {
    const props = renderList();

    props.onSaveReorderLevel(products[0], 10);

    await vi.waitFor(() => expect(quickEdit).toHaveBeenCalledWith({ id: "p1", reorderLevel: 10 }));
    expect(toastError).not.toHaveBeenCalled();
  });

  it("saves any restock point when the product has no maximum", async () => {
    const props = renderList();

    props.onSaveReorderLevel({ ...products[0], maxStockLevel: null } as Product, 500);

    await vi.waitFor(() => expect(quickEdit).toHaveBeenCalledWith({ id: "p1", reorderLevel: 500 }));
  });
});
