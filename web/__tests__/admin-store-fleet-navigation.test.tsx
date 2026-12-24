import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, renderHook, act } from "@testing-library/react";
import { StoreListTable } from "@/components/admin/stores/list/store-list-table";
import { StoreDialog } from "@/components/admin/dashboard/store-dialog";
import { useDebounce } from "@/hooks/use-debounce";
import { adminStoreDetailPath } from "@/lib/admin-routes";
import type { AdminStoreSummary } from "@/lib/types/admin";
import type { AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";

const push = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
}));

vi.mock("@/lib/store/use-admin-auth-store", () => ({
  useAdminAuthStore: () => ({ user: { role: "super_admin" } }),
  checkIsSuperAdmin: (role?: string) => role === "super_admin",
  checkHasPermission: (
    user: { role?: string; effective_permissions?: string[] } | null | undefined,
  ) => user?.role === "super_admin",
}));

const store: AdminStoreSummary = {
  id: "8f1b2c3d-4e5f-6071-8293-a4b5c6d7e8f9",
  name: "Pikarestiv Stores",
  owner: "Ada Owner",
  email: "ada@dumosrx.com",
  plan: "pro",
  status: "Active",
  date: "Jan 02, 2026",
  stores: 1,
  revenue: "₦120,000",
  device_id: "DESKTOP-9QK3ZLA",
};

const noop = () => undefined;

const renderTable = (overrides: Partial<AdminStoreSummary> = {}) =>
  render(
    <StoreListTable
      storeList={[{ ...store, ...overrides }]}
      pendingStoreId={null}
      router={{ push } as unknown as AppRouterInstance}
      handleImpersonate={noop}
      handleViewBilling={noop}
      setSelectedStore={noop}
      setIsSuspendDialogOpen={noop}
      setIsTrialDialogOpen={noop}
      setIsActivatePlanDialogOpen={noop}
      handleUnsuspend={noop}
      handleToggleDemo={noop}
      handleArchive={noop}
      handleRestore={noop}
      handlePurge={noop}
    />,
  );

describe("Store Fleet row navigation", () => {
  beforeEach(() => push.mockClear());

  it("opens the store detail page when the row itself is clicked", () => {
    renderTable();

    fireEvent.click(screen.getByText("Pikarestiv Stores"));

    expect(push).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith(adminStoreDetailPath(store.id));
  });

  it("keeps native table row semantics instead of turning the row into a link", () => {
    renderTable();

    const row = screen.getByRole("row", { name: /Pikarestiv Stores/ });

    expect(row.tagName).toBe("TR");
    expect(row).not.toHaveAttribute("role", "link");
    expect(row).not.toHaveAttribute("tabindex");
  });

  it("puts the link affordance on the store name cell", () => {
    renderTable();

    const link = screen.getByRole("link", { name: "Pikarestiv Stores" });

    expect(link.tagName).toBe("A");
    expect(link).toHaveAttribute("href", adminStoreDetailPath(store.id));

    fireEvent.click(link);

    expect(push).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith(adminStoreDetailPath(store.id));
  });

  it("leaves a modifier click on the store name to the browser so it can open a new tab", () => {
    renderTable();

    const link = screen.getByRole("link", { name: "Pikarestiv Stores" });
    for (const modifier of [{ metaKey: true }, { ctrlKey: true }, { shiftKey: true }]) {
      expect(fireEvent.click(link, modifier)).toBe(true);
    }
    expect(push).not.toHaveBeenCalled();
  });

  it("does not navigate when the kebab menu trigger is clicked", () => {
    renderTable();

    fireEvent.click(screen.getByRole("button", { name: /actions for/i }));

    expect(push).not.toHaveBeenCalled();
  });

  it("shows the town instead of the ids, which the search still matches on", () => {
    renderTable({ location: "Kano" });

    expect(screen.getByText("Kano")).toBeInTheDocument();
    expect(screen.queryByText(/DESKTOP-9QK3ZLA/)).not.toBeInTheDocument();
    expect(screen.queryByText(store.id)).not.toBeInTheDocument();
  });

  it("flags an archived store in the row", () => {
    renderTable({ is_archived: true });

    expect(screen.getByText("Archived")).toBeInTheDocument();
  });

  it("says Not known yet instead of a blank cell when the store has no figures yet", () => {
    renderTable({ sales_30d_amount: null, stock_at_cost: null });

    expect(screen.getAllByText("Not known yet")).toHaveLength(2);
  });
});

describe("Recent Stores deep link", () => {
  beforeEach(() => push.mockClear());

  it("sends 'View Full Profile' straight to the store detail page", () => {
    render(<StoreDialog selectedStore={store} setSelectedStore={noop} />);

    fireEvent.click(screen.getByRole("button", { name: "View Full Profile" }));

    expect(push).toHaveBeenCalledWith(adminStoreDetailPath(store.id));
    expect(push).not.toHaveBeenCalledWith(expect.stringContaining("/admin/stores?search="));
  });
});

describe("fleet search debounce", () => {
  it("only settles on the final keystroke after the delay", () => {
    vi.useFakeTimers();

    const { result, rerender } = renderHook(({ value }) => useDebounce(value, 300), {
      initialProps: { value: "D" },
    });

    rerender({ value: "DE" });
    rerender({ value: "DESKTOP" });

    expect(result.current).toBe("D");

    act(() => {
      vi.advanceTimersByTime(299);
    });
    expect(result.current).toBe("D");

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current).toBe("DESKTOP");

    vi.useRealTimers();
  });
});
