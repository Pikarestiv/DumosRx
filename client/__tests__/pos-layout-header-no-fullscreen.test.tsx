import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { createRef } from "react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/context/store-context", () => ({ useStore: () => ({ storeProfile: { id: "s1", name: "Front" }, availableStores: [] }) }));
vi.mock("@/lib/hooks/use-permissions", () => ({ useHasPermission: () => true }));
vi.mock("@/lib/hooks/use-feature-gate", () => ({ useFeatureGate: () => ({ canManageMultiStore: false }) }));
vi.mock("@/components/dashboard/sync-indicator", () => ({ SyncIndicator: () => null }));
vi.mock("@/lib/hooks/use-online-orders", () => ({
  usePendingOnlineOrdersQuery: () => ({ allowed: true, isOnline: true, pendingCount: 0, hasMore: false, dataUpdatedAt: 0 }),
  formatPendingBadge: (n: number) => String(n),
}));

import { POSLayoutHeader } from "@/components/pos/pos-layout-header";

describe("POS header actions", () => {
  it("has no fullscreen control and keeps calculator then online orders in order", () => {
    render(
      <POSLayoutHeader searchTerm="" onSearchChange={() => {}} onKeyDown={() => {}} searchInputRef={createRef()} heldSalesCount={0} onOpenHeldSales={() => {}} onOpenScanMode={() => {}} />,
    );
    const header = screen.getByRole("banner");
    expect(within(header).queryByRole("button", { name: /fullscreen/i })).toBeNull();
    const names = within(header).getAllByRole("button").map((b) => b.getAttribute("aria-label"));
    const calculator = names.indexOf("Calculator");
    expect(calculator).toBeGreaterThan(-1);
    expect(names[calculator + 1]).toBe("Online orders");
  });
});
