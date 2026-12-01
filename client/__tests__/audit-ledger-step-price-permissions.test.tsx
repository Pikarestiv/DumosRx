import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { createRef } from "react";
import type { AuditItem } from "@/components/stock-batch/stock-audits";

const hasPermission = vi.fn((_key: string) => true);

vi.mock("@/hooks/use-media-query", () => ({
  useMediaQuery: () => true,
}));

vi.mock("@/lib/hooks/use-permissions", () => ({
  useHasPermission: (key: string) => hasPermission(key),
}));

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
    scrollToIndex: vi.fn(),
  }),
}));

vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({ storeProfile: { uppercase_display_enabled: 0 } }),
}));

import { AuditLedgerStep } from "@/components/stock-batch/audit-ledger-step";

const item: AuditItem = {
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
} as AuditItem;

function renderLedger() {
  render(
    <AuditLedgerStep
      items={[item]}
      totalItems={1}
      isLoading={false}
      presync={{ state: "ready", error: null, notice: null, retry: vi.fn(), countAnyway: vi.fn() }}
      onUpdateItem={vi.fn()}
      onCountRow={vi.fn()}
      onClearCount={vi.fn()}
      categories={[{ id: "Analgesics", label: "Analgesics", count: 1 }]}
      selectedCategory="__all__"
      setSelectedCategory={vi.fn()}
      countStatus="all"
      setCountStatus={vi.fn()}
      countedCount={0}
      search=""
      setSearch={vi.fn()}
      scrollElementRef={createRef<HTMLDivElement>()}
      sort={{ sortKey: null, direction: "asc", toggleSort: vi.fn() }}
    />,
  );
}

describe("Audit ledger cost/price edit permissions", () => {
  beforeEach(() => {
    hasPermission.mockReset();
    hasPermission.mockImplementation(() => true);
  });

  it("checks both product price keys", () => {
    renderLedger();
    expect(hasPermission).toHaveBeenCalledWith("edit_product_cost");
    expect(hasPermission).toHaveBeenCalledWith("edit_product_price");
  });

  it("renders counted quantity input plus both modal edit pencils when both keys are held", () => {
    renderLedger();
    expect(screen.getAllByRole("spinbutton")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Edit cost price for Panadol" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Edit selling price for Panadol" })).toBeTruthy();
  });

  it("drops only the cost price edit pencil without edit_product_cost", () => {
    hasPermission.mockImplementation(
      (key: string) => key !== "edit_product_cost",
    );
    renderLedger();
    expect(screen.queryByRole("button", { name: "Edit cost price for Panadol" })).toBeNull();
    expect(screen.getByRole("button", { name: "Edit selling price for Panadol" })).toBeTruthy();
  });

  it("drops only the selling price edit pencil without edit_product_price", () => {
    hasPermission.mockImplementation(
      (key: string) => key !== "edit_product_price",
    );
    renderLedger();
    expect(screen.getByRole("button", { name: "Edit cost price for Panadol" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Edit selling price for Panadol" })).toBeNull();
  });

  it("hides both price edit pencils when neither price key is held", () => {
    hasPermission.mockImplementation(
      (key: string) =>
        key !== "edit_product_cost" && key !== "edit_product_price",
    );
    renderLedger();
    expect(screen.getAllByRole("spinbutton")).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Edit cost price for Panadol" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Edit selling price for Panadol" })).toBeNull();
  });
});
