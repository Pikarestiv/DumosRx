import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { StoreListTable } from "@/components/admin/stores/list/store-list-table";
import type { AdminStoreSummary } from "@/lib/types/admin";

const { authState } = vi.hoisted(() => ({
  authState: {
    user: null as { role: string } | null,
  },
}));

vi.mock("@/lib/store/use-admin-auth-store", () => ({
  useAdminAuthStore: () => ({ user: authState.user }),
  checkIsSuperAdmin: (role?: string) => role === "super_admin",
  checkHasPermission: () => false,
}));

/**
 * A-139: GET /admin/stores strips the money fields for a non-super_admin
 * caller, so the money columns are hidden rather than rendered empty.
 */
describe("Stores list money column gating", () => {
  const store: AdminStoreSummary = {
    id: "store-1",
    name: "Test Store",
    owner: "Jane Owner",
    plan: "Pro",
    status: "Active",
    date: "2 days ago",
    stores: 1,
  } as AdminStoreSummary;

  const noop = () => {};
  const actions = {
    handleImpersonate: noop,
    handleViewBilling: noop,
    setSelectedStore: noop,
    setIsSuspendDialogOpen: noop,
    setIsTrialDialogOpen: noop,
    setIsActivatePlanDialogOpen: noop,
    handleUnsuspend: noop,
    handleToggleDemo: noop,
    handleArchive: noop,
    handleRestore: noop,
    handlePurge: noop,
  };

  it("hides the money columns for a delegated admin", () => {
    authState.user = { role: "agent" };
    render(
      <StoreListTable
        storeList={[store]}
        isLoading={false}
        pendingStoreId={null}
        router={{ push: noop } as never}
        {...actions}
      />,
    );

    expect(screen.queryByText("Sales, 30 days")).not.toBeInTheDocument();
    expect(screen.queryByText("Stock at cost")).not.toBeInTheDocument();
  });

  it("shows the money columns for a super_admin", () => {
    authState.user = { role: "super_admin" };
    render(
      <StoreListTable
        storeList={[store]}
        isLoading={false}
        pendingStoreId={null}
        router={{ push: noop } as never}
        {...actions}
      />,
    );

    expect(screen.getByText("Sales, 30 days")).toBeInTheDocument();
    expect(screen.getByText("Stock at cost")).toBeInTheDocument();
  });
});
