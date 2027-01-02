import { describe, it, expect, vi, beforeEach } from "vitest";
import { useTimeFormatPreference } from "@/lib/store/use-time-format-preference";
import { fireEvent, render, screen } from "@testing-library/react";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

import { ProductOverviewCards } from "@/components/products/product-details/product-overview-cards";
import { ProductDetailTabNav } from "@/components/products/product-detail-tab-nav";
import { Tabs } from "@/components/ui/tabs";
import type { Product } from "@/components/products/types";
import type { StockBatch } from "@/lib/types/stock-batch";

const product = {
  id: "p1",
  name: "Visita Soap Big",
  category: "Toiletries",
  barcode: "1003",
  sellingPrice: 1500,
  stockQuantity: 15,
  reorderLevel: 5,
  lastAuditedAt: null,
} as unknown as Product;

const batch = (id: string, quantity: number, cost: number, created: string) =>
  ({ id, product_id: "p1", quantity, cost_price: cost, created_at: created, expiry_date: null }) as unknown as StockBatch;

const batches = [
  batch("b1", 13, 650, "2026-10-01T08:00:00Z"),
  batch("b2", 1, 800, "2026-10-05T08:00:00Z"),
  batch("b3", 1, 800, "2026-10-09T08:00:00Z"),
];

const renderCards = (overrides: Partial<Parameters<typeof ProductOverviewCards>[0]> = {}) =>
  render(
    <ProductOverviewCards
      product={product}
      batches={batches}
      creator={{ name: "Pikalocal Restiv", created_at: "2026-10-13T14:05:00" }}
      formatPrice={(n) => `₦${n}`}
      onOpenCostBreakdown={vi.fn()}
      onEditProduct={vi.fn()}
      {...overrides}
    />,
  );

describe("product details cards", () => {
  beforeEach(() => useTimeFormatPreference.getState().setTimeFormat("24h"));

  it("shows margin and profit worked out from the batch-weighted average cost", () => {
    renderCards();
    expect(screen.getByText("Avg cost ₦670")).toBeTruthy();
    expect(screen.getByText("55.3%", { selector: "div.text-xl" })).toBeTruthy();
    expect(screen.getByText("₦830 profit per unit")).toBeTruthy();
    expect(screen.getByText("Markup on avg cost: 123.9%")).toBeTruthy();
  });

  it("shows the maximum stock beside the restock point when one is set", () => {
    renderCards({ product: { ...product, maxStockLevel: 40 } as unknown as Product });
    expect(screen.getByText("Reorder at 5 · Max 40")).toBeTruthy();
  });

  it("shows only the restock point when the product has no maximum", () => {
    renderCards({ product: { ...product, maxStockLevel: null } as unknown as Product });
    expect(screen.getByText("Reorder at 5")).toBeTruthy();
    expect(screen.queryByText(/Max /)).toBeNull();
  });

  it("opens the cost breakdown from the 'From N batches' link", () => {
    const onOpenCostBreakdown = vi.fn();
    renderCards({ onOpenCostBreakdown });
    fireEvent.click(screen.getByRole("button", { name: /From 3 batches/ }));
    expect(onOpenCostBreakdown).toHaveBeenCalledOnce();
  });

  it("hides every cost-derived figure from a user who may not view cost", () => {
    renderCards({ canViewCost: false });
    expect(screen.queryByText(/Avg cost ₦/)).toBeNull();
    expect(screen.queryByText(/profit per unit/)).toBeNull();
    expect(screen.queryByText(/Markup/)).toBeNull();
    expect(screen.queryByRole("button", { name: /From 3 batches/ })).toBeNull();
  });

  it("leaves out Stock & expiry for an item that keeps no quantity, since there is no expiry or count to show", () => {
    renderCards({ product: { ...product, trackStock: false } as Product, batches: [] });
    expect(screen.queryByText("Stock & expiry")).toBeNull();
    expect(screen.queryByText("Next expiry")).toBeNull();
    expect(screen.queryByRole("button", { name: "Count now" })).toBeNull();
  });

  it("hides the Batches tab only for an item that keeps no quantity and has no batches", () => {
    const tabs = (showBatches: boolean) =>
      render(
        <Tabs value="details">
          <ProductDetailTabNav batchCount={0} showBatches={showBatches} />
        </Tabs>,
      );
    const hidden = tabs(false);
    expect(screen.queryByRole("tab", { name: /batches/i })).toBeNull();
    hidden.unmount();
    tabs(true);
    expect(screen.getByRole("tab", { name: /batches/i })).toBeTruthy();
  });

  it("says a product was never counted until it has been", () => {
    renderCards();
    expect(screen.getByText("Never")).toBeTruthy();
  });

  it("shows when the product was last counted, with its time", () => {
    renderCards({ product: { ...product, lastAuditedAt: "2026-11-02T09:30:00" } as Product });
    expect(screen.queryByText("Never")).toBeNull();
    expect(screen.getByText("02/11/2026 09:30")).toBeTruthy();
  });

  it("sends 'Count now' to the stock adjustment screen for this product", () => {
    renderCards();
    fireEvent.click(screen.getByRole("button", { name: "Count now" }));
    expect(push).toHaveBeenCalledWith("/inventory/batches?action=adjust&productId=p1");
  });

  it("offers Add details when the product has no generic name or dosage form", () => {
    renderCards();
    expect(screen.getByRole("button", { name: /Add details/ })).toBeTruthy();
  });
});

describe("product details cards: Pricing", () => {
  it("labels the Pricing action as the selling price, and opens the product edit form from it", () => {
    const onEditProduct = vi.fn();
    renderCards({ onEditProduct });

    fireEvent.click(screen.getByRole("button", { name: "Change selling price" }));

    expect(onEditProduct).toHaveBeenCalledWith(product, "sellingPrice");
    expect(screen.queryByRole("button", { name: "Change price" })).toBeNull();
  });
});

describe("product details cards: Next expiry", () => {
  const withExpiry = [
    { ...batches[0], expiry_date: "2027-06-30" },
    { ...batches[1], expiry_date: "2027-01-31" },
    batches[2],
  ] as StockBatch[];

  it("edits the details of the batch that expires first", () => {
    const onEditBatch = vi.fn();
    renderCards({ batches: withExpiry, onEditBatch });

    expect(screen.getByText("31/01/2027")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));

    expect(onEditBatch).toHaveBeenCalledWith(expect.objectContaining({ id: "b2" }));
  });

  it("opens the batch list to pick one when several batches have no expiry", () => {
    const onEditBatch = vi.fn();
    renderCards({ onEditBatch });

    fireEvent.click(screen.getByRole("button", { name: "Add" }));

    expect(onEditBatch).toHaveBeenCalledOnce();
    expect(onEditBatch).toHaveBeenCalledWith(undefined);
  });

  it("opens the only batch straight away when adding an expiry", () => {
    const onEditBatch = vi.fn();
    renderCards({ batches: [batches[0]], onEditBatch });

    fireEvent.click(screen.getByRole("button", { name: "Add" }));

    expect(onEditBatch).toHaveBeenCalledWith(expect.objectContaining({ id: "b1" }));
  });

  it("offers no Add or Edit to a user who may not edit batch details", () => {
    renderCards({ batches: withExpiry });

    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Add" })).toBeNull();
    expect(screen.getByText("31/01/2027")).toBeTruthy();
  });
});

describe("product detail tab bar", () => {
  it("shows the batch count and keeps the active tab's label readable as the selected tab", () => {
    render(
      <Tabs value="batches">
        <ProductDetailTabNav batchCount={3} />
      </Tabs>,
    );
    const active = screen.getByRole("tab", { name: "Batches (3)" });
    expect(active.getAttribute("aria-selected")).toBe("true");
    expect(active.className).toContain("data-[state=active]:bg-transparent");
    expect(screen.getByRole("tab", { name: "Details" }).getAttribute("aria-selected")).toBe("false");
    expect(screen.getByRole("tab", { name: "Movements" })).toBeTruthy();
  });
});
