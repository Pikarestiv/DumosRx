import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { HeaderStoreSwitcher } from "@/components/dashboard/header-store-switcher";
import { usePOSCartStore, type CartItem } from "@/lib/hooks/use-pos-cart-store";
import type { StoreProfile } from "@/lib/context/store-context";

vi.mock("@/hooks/use-media-query", () => ({ useMediaQuery: () => true }));
vi.mock("@/lib/hooks/use-feature-gate", () => ({
  useFeatureGate: () => ({ canManageMultiStore: true, getUpgradeMessage: () => "" }),
}));
vi.mock("@/components/ui/tooltip", () => ({
  Tooltip: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  TooltipTrigger: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  TooltipContent: () => null,
}));
vi.mock("@/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuTrigger: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuContent: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuItem: ({ children, onClick }: React.HTMLAttributes<HTMLDivElement>) => (
    <div role="menuitem" onClick={onClick}>{children}</div>
  ),
  DropdownMenuSeparator: () => <hr />,
}));
vi.mock("@/components/settings/store/fleet-form-dialog", () => ({ FleetFormDialog: () => null }));
vi.mock("@/lib/hooks/use-stock-audit-draft", () => ({ hasActiveStockAuditCount: () => false }));
vi.mock("@tanstack/react-query", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-query")>()),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));

const insertMock = vi.fn();
vi.mock("@/lib/db/local-database", () => ({ insert: (...args: unknown[]) => insertMock(...args) }));

const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast: toastMock }));

const stores = [
  { id: "store-1", name: "Main Pharmacy", vat_percentage: 0, currency: "NGN" } as StoreProfile,
  { id: "store-2", name: "Second Branch", vat_percentage: 0, currency: "NGN" } as StoreProfile,
];

const line = (id: string, quantity: number, unitPrice: number) =>
  ({ id, product_id: id, name: id, quantity, unit_price: unitPrice, original_unit_price: unitPrice, subtotal: quantity * unitPrice, stock: 10 }) as unknown as CartItem;

function openSwitchTo(onSwitchStore = vi.fn()) {
  render(
    <HeaderStoreSwitcher storeProfile={stores[0]} availableStores={stores} activeStoreId="store-1" onSwitchStore={onSwitchStore} isAdmin />,
  );
  fireEvent.click(screen.getByText("Second Branch"));
  return onSwitchStore;
}

describe("HeaderStoreSwitcher with a sale in progress", () => {
  beforeEach(() => {
    insertMock.mockReset().mockResolvedValue(undefined);
    toastMock.success.mockReset();
    toastMock.error.mockReset();
    usePOSCartStore.setState({ cart: [line("a", 2, 2500), line("b", 1, 2500)], discount: 0, discountType: "fixed", isResellerSale: false, markupType: null });
  });

  it("asks what to do with the sale before switching and names its size", () => {
    const onSwitchStore = openSwitchTo();

    expect(screen.getByText("You have a sale in progress")).toBeTruthy();
    expect(screen.getByText(/3 items · .*7,500 at checkout on this device/)).toBeTruthy();
    expect(onSwitchStore).not.toHaveBeenCalled();
  });

  it("holds the sale at the outgoing branch, then switches and says where it went", async () => {
    const onSwitchStore = openSwitchTo();

    fireEvent.click(screen.getByRole("button", { name: /Hold sale and switch/ }));

    await waitFor(() => expect(onSwitchStore).toHaveBeenCalledWith("store-2"));
    const [table, row] = insertMock.mock.calls[0] as [string, { total_amount: number; items_json: string; customer_name: string }];
    expect(table).toBe("held_transactions");
    expect(row.total_amount).toBe(7500);
    expect(JSON.parse(row.items_json)).toHaveLength(2);
    expect(row.customer_name).toBe("Walk-in Customer");
    expect(usePOSCartStore.getState().cart).toEqual([]);
    expect(toastMock.success).toHaveBeenCalledWith("Now working as Second Branch.", {
      description: "Your sale is held at Main Pharmacy. Find it under Held sales when you switch back to Main Pharmacy.",
    });
  });

  it("discards the sale without holding it, then switches", async () => {
    const onSwitchStore = openSwitchTo();

    fireEvent.click(screen.getByRole("button", { name: "Discard sale and switch" }));

    await waitFor(() => expect(onSwitchStore).toHaveBeenCalledWith("store-2"));
    expect(insertMock).not.toHaveBeenCalled();
    expect(usePOSCartStore.getState().cart).toEqual([]);
    expect(toastMock.success).toHaveBeenCalledWith("Now working as Second Branch.", { description: "The sale was discarded." });
  });

  it("stays on the branch with the sale intact when cancelled", () => {
    const onSwitchStore = openSwitchTo();

    fireEvent.click(screen.getByRole("button", { name: "Cancel, stay on Main Pharmacy" }));

    expect(onSwitchStore).not.toHaveBeenCalled();
    expect(usePOSCartStore.getState().cart).toHaveLength(2);
  });

  it("does not switch or clear the sale when holding it fails", async () => {
    insertMock.mockRejectedValue(new Error("disk full"));
    const onSwitchStore = openSwitchTo();

    fireEvent.click(screen.getByRole("button", { name: /Hold sale and switch/ }));

    await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith("Couldn't hold the sale, so the branch wasn't switched."));
    expect(onSwitchStore).not.toHaveBeenCalled();
    expect(usePOSCartStore.getState().cart).toHaveLength(2);
  });

  it("switches straight away when checkout is empty", () => {
    usePOSCartStore.setState({ cart: [] });
    const onSwitchStore = openSwitchTo();

    expect(onSwitchStore).toHaveBeenCalledWith("store-2");
    expect(screen.queryByText("You have a sale in progress")).toBeNull();
  });
});
