import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StoreListTable } from "@/components/admin/stores/list/store-list-table";
import { BroadcastsTab } from "@/components/admin/views/broadcasts-tab";
import type { AdminBroadcast, AdminStoreSummary } from "@/lib/types/admin";
import type { AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";

const { authState } = vi.hoisted(() => ({
  authState: {
    user: null as { role: string; effective_permissions?: string[] } | null,
  },
}));

vi.mock("@/lib/store/use-admin-auth-store", () => ({
  useAdminAuthStore: () => ({ user: authState.user }),
  checkIsSuperAdmin: (role?: string) => role === "super_admin",
  checkHasPermission: (
    user: { role?: string; effective_permissions?: string[] } | null | undefined,
    permission: string,
  ) => {
    if (!user) return false;
    if (user.role === "super_admin") return true;
    return (user.effective_permissions ?? []).includes(permission);
  },
}));

const mockBroadcast: AdminBroadcast = {
  id: "broadcast-1",
  title: "Scheduled Maintenance",
  message: "The platform will be briefly unavailable tonight.",
  type: "info",
  target_type: "all",
  is_active: true,
};

vi.mock("@tanstack/react-query", async () => {
  const actual = await vi.importActual<typeof import("@tanstack/react-query")>(
    "@tanstack/react-query",
  );
  return {
    ...actual,
    useQuery: () => ({ data: [mockBroadcast], isLoading: false }),
    useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  };
});

vi.mock("@/lib/api/admin-hooks", () => ({
  useDeleteBroadcastMutation: () => ({ mutate: vi.fn() }),
}));

vi.mock("@/lib/api/client", () => ({
  webApiClient: {
    adminGetBroadcasts: vi.fn(),
    createBroadcast: vi.fn(),
    updateBroadcast: vi.fn(),
    toggleBroadcast: vi.fn(),
  },
}));

const store: AdminStoreSummary = {
  id: "8f1b2c3d-4e5f-6071-8293-a4b5c6d7e8f9",
  name: "Gated Test Store",
  owner: "Ada Owner",
  email: "ada@dumosrx.com",
  plan: "free",
  status: "Active",
  date: "Jan 02, 2026",
};

const noop = () => undefined;

const rowActionHandlers = {
  handleImpersonate: noop,
  handleViewBilling: noop,
  handleOpenSuspend: noop,
  handleOpenHelpSignIn: noop,
  handleOpenChangePlan: noop,
  handleUnsuspend: noop,
  handleToggleDemo: noop,
  handleArchive: noop,
  handleRestore: noop,
  handlePurge: noop,
};

describe("StoreListTable real permission-slug mapping", () => {
  const renderTable = () =>
    render(
      <StoreListTable
        storeList={[store]}
        pendingStoreId={null}
        router={{ push: vi.fn() } as unknown as AppRouterInstance}
        {...rowActionHandlers}
      />,
    );

  const openMenu = async () => {
    await userEvent.click(screen.getByRole("button", { name: /actions for/i }));
    await screen.findByText("Open store");
  };

  it("hides Impersonate and Suspend for a platform_admin holding neither permission", async () => {
    authState.user = { role: "platform_admin", effective_permissions: [] };
    renderTable();
    await openMenu();

    expect(screen.queryByText("Use as this store")).not.toBeInTheDocument();
    expect(screen.queryByText("Suspend")).not.toBeInTheDocument();
  });

  it("shows Impersonate and Suspend for a platform_admin holding both permissions", async () => {
    authState.user = {
      role: "platform_admin",
      effective_permissions: ["impersonate_store", "manage_account_status"],
    };
    renderTable();
    await openMenu();

    expect(screen.getByText("Use as this store")).toBeInTheDocument();
    expect(screen.getByText("Suspend")).toBeInTheDocument();
  });

  it("hides Change plan from a platform_admin whose grant_trials was revoked", async () => {
    authState.user = { role: "platform_admin", effective_permissions: ["impersonate_store"] };
    renderTable();
    await openMenu();

    expect(screen.queryByText("Change plan")).not.toBeInTheDocument();
  });

  it("shows Change plan to an agent granted grant_trials", async () => {
    authState.user = { role: "agent", effective_permissions: ["grant_trials"] };
    renderTable();
    await openMenu();

    expect(screen.getByText("Change plan")).toBeInTheDocument();
  });

  it("shows Use as this store, Suspend and the test-store toggle for a super_admin regardless of effective_permissions", async () => {
    authState.user = { role: "super_admin", effective_permissions: [] };
    renderTable();
    await openMenu();

    expect(screen.getByText("Use as this store")).toBeInTheDocument();
    expect(screen.getByText("Suspend")).toBeInTheDocument();
    expect(screen.getByText("Mark as test store")).toBeInTheDocument();
  });
});

describe("BroadcastsTab permission gating", () => {
  it("hides New Broadcast and the per-row action menu without send_notifications", () => {
    authState.user = { role: "platform_admin", effective_permissions: [] };
    render(<BroadcastsTab />);

    expect(screen.queryByText("New Broadcast")).not.toBeInTheDocument();
    expect(screen.getByText(mockBroadcast.title)).toBeInTheDocument();
    expect(screen.queryByText("Edit Broadcast")).not.toBeInTheDocument();
  });

  it("shows New Broadcast and the per-row action menu once send_notifications is granted", async () => {
    authState.user = { role: "agent", effective_permissions: ["send_notifications"] };
    render(<BroadcastsTab />);

    expect(screen.getByText("New Broadcast")).toBeInTheDocument();

    const rowMenuTrigger = screen.getByRole("button", { name: "" });
    await userEvent.click(rowMenuTrigger);

    expect(await screen.findByText("Edit Broadcast")).toBeInTheDocument();
    expect(screen.getByText("Delete Permanent")).toBeInTheDocument();
  });

  it("shows New Broadcast and the per-row action menu to super_admin regardless of effective_permissions", async () => {
    authState.user = { role: "super_admin", effective_permissions: [] };
    render(<BroadcastsTab />);

    expect(screen.getByText("New Broadcast")).toBeInTheDocument();

    const rowMenuTrigger = screen.getByRole("button", { name: "" });
    await userEvent.click(rowMenuTrigger);

    expect(await screen.findByText("Edit Broadcast")).toBeInTheDocument();
  });
});
