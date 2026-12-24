import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { UserProfilePanel } from "@/components/admin/users/user-profile-panel";
import type { AdminUser } from "@/lib/types/admin";

const { viewerRole } = vi.hoisted(() => ({ viewerRole: { current: "super_admin" } }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("@/lib/store/use-admin-auth-store", () => ({
  useAdminAuthStore: (selector?: (state: { user: { role: string } | null }) => unknown) => {
    const state = { user: { role: viewerRole.current } };
    return selector ? selector(state) : state;
  },
  checkIsSuperAdmin: (role?: string) => role === "super_admin",
}));

vi.mock("@/lib/api/admin-hooks-users", () => ({
  useUpdateUserProfileMutation: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

vi.mock("@/lib/api/admin-hooks", () => ({
  useStoreStaff: () => ({ data: { data: [] }, isLoading: false, isError: false }),
}));

vi.mock("@/lib/api/release-hooks", () => ({
  useAdminClientVersion: () => ({ data: undefined }),
}));

vi.mock("@/lib/api/admin-hooks-roles", () => ({
  useUpdateUserPermissionOverridesMutation: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useAdminRoles: () => ({ data: { roles: [{ name: "Support Lead", slug: "support_lead" }] } }),
}));

function buildUser(overrides: Partial<AdminUser>): AdminUser {
  return {
    id: "u1",
    name: "Target User",
    email: "target@dumosrx.com",
    role: "Platform Admin",
    role_slug: "platform_admin",
    status: "Active",
    ...overrides,
  };
}

describe("UserProfilePanel — Manage Permissions gate", () => {
  it("shows Manage Permissions for a platform_admin target when the viewer is super_admin", () => {
    viewerRole.current = "super_admin";
    render(
      <UserProfilePanel
        user={buildUser({ role_slug: "platform_admin" })}
      />,
    );
    expect(screen.getByRole("button", { name: /manage permissions/i })).toBeInTheDocument();
  });

  it("shows Manage Permissions for an agent target when the viewer is super_admin", () => {
    viewerRole.current = "super_admin";
    render(
      <UserProfilePanel
        user={buildUser({ role: "Agent", role_slug: "agent" })}
      />,
    );
    expect(screen.getByRole("button", { name: /manage permissions/i })).toBeInTheDocument();
  });

  it("hides Manage Permissions for a super_admin target", () => {
    viewerRole.current = "super_admin";
    render(
      <UserProfilePanel
        user={buildUser({ role: "Super Admin", role_slug: "super_admin" })}
      />,
    );
    expect(screen.queryByRole("button", { name: /manage permissions/i })).not.toBeInTheDocument();
  });

  it("hides Manage Permissions for a store_owner target even when the viewer is super_admin", () => {
    viewerRole.current = "super_admin";
    render(
      <UserProfilePanel
        user={buildUser({ role: "Store Owner", role_slug: "store_owner" })}
      />,
    );
    expect(screen.queryByRole("button", { name: /manage permissions/i })).not.toBeInTheDocument();
  });

  it("hides Manage Permissions entirely when the viewer is not super_admin", () => {
    viewerRole.current = "agent";
    render(
      <UserProfilePanel
        user={buildUser({ role_slug: "platform_admin" })}
      />,
    );
    expect(screen.queryByRole("button", { name: /manage permissions/i })).not.toBeInTheDocument();
  });
});

describe("UserProfilePanel — role field in Edit Profile", () => {
  function openEditForm(user: AdminUser) {
    viewerRole.current = "super_admin";
    render(<UserProfilePanel user={user} />);
    fireEvent.click(screen.getByRole("button", { name: /edit profile/i }));
  }

  it("offers the role field for a platform account", () => {
    openEditForm(buildUser({ role_slug: "platform_admin" }));
    expect(screen.getByLabelText("Role")).toBeInTheDocument();
  });

  it("hides the role field for a store owner and keeps the contact fields", () => {
    openEditForm(buildUser({ role: "Store Owner", role_slug: "store_owner", is_store_owner: true, store_id: "s1" }));
    expect(screen.queryByLabelText("Role")).not.toBeInTheDocument();
    expect(screen.queryByText("Platform Admin")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Phone")).toBeInTheDocument();
  });

  it("hides the role field for a store staff member", () => {
    openEditForm(buildUser({ role: "Sales Staff", role_slug: "sales_staff", store_id: "s1" }));
    expect(screen.queryByLabelText("Role")).not.toBeInTheDocument();
  });

  it("hides the role field for a store owner whose role slug is a platform one", () => {
    openEditForm(buildUser({ role_slug: "platform_admin", is_store_owner: true, store_id: "s1" }));
    expect(screen.queryByLabelText("Role")).not.toBeInTheDocument();
  });
});
