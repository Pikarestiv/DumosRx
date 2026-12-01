import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { createRef } from "react";
import type { AuditItem } from "@/components/stock-batch/stock-audits";

vi.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: ({ count, estimateSize }: { count: number; estimateSize: () => number }) => ({
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({
        key: index,
        index,
        start: index * estimateSize(),
        size: estimateSize(),
      })),
    getTotalSize: () => count * estimateSize(),
    measureElement: () => {},
    scrollToIndex: vi.fn(),
  }),
}));

vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({ storeProfile: { uppercase_display_enabled: 0 } }),
}));

vi.mock("@/hooks/use-media-query", () => ({
  useMediaQuery: () => true,
}));

vi.mock("@/lib/hooks/use-permissions", () => ({
  useHasPermission: () => true,
}));

import { AuditLedgerStep } from "@/components/stock-batch/audit-ledger-step";

function item(overrides: Partial<AuditItem> = {}): AuditItem {
  return {
    id: "i1",
    name: "Panadol",
    sku: "SKU-1",
    category: "Analgesics",
    systemQty: 10,
    countedQty: 10,
    costPrice: 100,
    countedCostPrice: 100,
    sellingPrice: 150,
    countedSellingPrice: 150,
    ...overrides,
  };
}

describe("AuditLedgerStep virtualized rows", () => {
  const baseProps = {
    totalItems: 3,
    isLoading: false,
    presync: { state: "ready" as const, error: null, notice: null, retry: vi.fn(), countAnyway: vi.fn() },
    onUpdateItem: vi.fn(),
    onCountRow: vi.fn(),
    onClearCount: vi.fn(),
    categories: [{ id: "Analgesics", label: "Analgesics", count: 3 }],
    selectedCategory: "__all__",
    setSelectedCategory: vi.fn(),
    countStatus: "all" as const,
    setCountStatus: vi.fn(),
    countedCount: 0,
    search: "",
    setSearch: vi.fn(),
    scrollElementRef: createRef<HTMLDivElement>(),
    sort: { sortKey: null, direction: "asc" as const, toggleSort: vi.fn() },
  };

  it("renders a row per item with counted qty spinbutton and modal price pencils", () => {
    render(
      <AuditLedgerStep
        {...baseProps}
        items={[
          item({ id: "a", name: "Panadol" }),
          item({ id: "b", name: "Amoxil" }),
          item({ id: "c", name: "Flagyl" }),
        ]}
      />,
    );

    expect(screen.getByText("Panadol")).toBeTruthy();
    expect(screen.getByText("Amoxil")).toBeTruthy();
    expect(screen.getByText("Flagyl")).toBeTruthy();
    expect(screen.getAllByRole("spinbutton")).toHaveLength(3);
    expect(screen.getAllByRole("button", { name: /Edit cost price for/ })).toHaveLength(3);
    expect(screen.getAllByRole("button", { name: /Edit selling price for/ })).toHaveLength(3);
  });

  it("still totals the rows currently shown", () => {
    render(
      <AuditLedgerStep
        {...baseProps}
        items={[item({ id: "a", countedQty: 12 }), item({ id: "b", countedQty: 7 })]}
      />,
    );

    expect(screen.getByText("-1")).toBeTruthy();
  });

  it("shows the empty state when nothing matches", () => {
    render(<AuditLedgerStep {...baseProps} items={[]} search="zzz" />);
    expect(screen.getByText(/No items match/i)).toBeTruthy();
  });
});
