import type { AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { UserTable } from "@/components/admin/users/user-table";
import { UserProfilePanel } from "@/components/admin/users/user-profile-panel";
import { useAdminAuthStore } from "@/lib/store/use-admin-auth-store";
import { formatDateSafe } from "@/lib/utils/date-utils";
import type { AdminUser } from "@/lib/types/admin";

const { request } = vi.hoisted(() => ({ request: vi.fn() }));

vi.mock("@/lib/api/client", () => ({ webApiClient: { request } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const JOINED_ISO = "2026-03-01T08:15:00+00:00";
const SIGNED_IN_ISO = "2026-12-20T14:30:00+00:00";

const owner = {
  id: "user-1",
  name: "Ada Owner",
  email: "ada@example.com",
  role: "Store Owner",
  role_slug: "store_owner",
  store: "Ada Pharmacy",
  status: "Active",
  lastActive: "4 days ago",
  joinedAt: "Mar 01, 2026",
  last_login_at: SIGNED_IN_ISO,
  created_at: JOINED_ISO,
} as AdminUser;

const noop = () => undefined;

const renderTable = (user: AdminUser) =>
  render(
    <UserTable
      userList={[user]}
      isLoading={false}
      error={null}
      refetch={noop}
      setSelectedUser={noop}
      router={{ push: noop } as unknown as AppRouterInstance}
      setIsNotifyDialogOpen={noop}
      setIsResetDialogOpen={noop}
      setIsDeactivateDialogOpen={noop}
      setIsReactivateDialogOpen={noop}
      setIsDeleteDialogOpen={noop}
      setIsTrialDialogOpen={noop}
      setIsActivatePlanDialogOpen={noop}
    />,
  );

describe("platform users show sign-in and join dates under their own labels", () => {
  beforeEach(() => {
    request.mockReset();
    request.mockResolvedValue({ data: [], roles: [] });
    useAdminAuthStore.setState({ user: { id: "a1", email: "a@dumosrx.com", first_name: "A", last_name: "B", role: "super_admin" } });
  });

  it("labels the table column Last signed in and the date under it Joined", () => {
    renderTable(owner);

    expect(screen.getByRole("columnheader", { name: /last signed in/i })).toBeTruthy();
    expect(screen.queryByRole("columnheader", { name: /last active/i })).toBeNull();
    expect(screen.getByText("4 days ago")).toBeTruthy();
    expect(screen.getByText(`Joined ${formatDateSafe(JOINED_ISO, "dd/MM/yyyy HH:mm")}`)).toBeTruthy();
  });

  it("falls back to the legacy join string when an older server sends no created_at", () => {
    renderTable({ ...owner, created_at: undefined });

    expect(screen.getByText("Joined Mar 01, 2026")).toBeTruthy();
  });

  it("shows Joined and Last signed in with full timestamps on the profile panel", () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    render(
      <QueryClientProvider client={client}>
        <UserProfilePanel user={owner} />
      </QueryClientProvider>,
    );

    expect(screen.getByText("Joined")).toBeTruthy();
    expect(screen.getByText(formatDateSafe(JOINED_ISO, "dd/MM/yyyy HH:mm"))).toBeTruthy();
    expect(screen.getByText("Last signed in")).toBeTruthy();
    expect(screen.getByText(formatDateSafe(SIGNED_IN_ISO, "dd/MM/yyyy HH:mm"))).toBeTruthy();
    expect(screen.queryByText(/member since/i)).toBeNull();
  });

  it("says Never on the profile panel for an account that has never signed in", () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    render(
      <QueryClientProvider client={client}>
        <UserProfilePanel user={{ ...owner, last_login_at: null, lastActive: "Never" }} />
      </QueryClientProvider>,
    );

    expect(screen.getByText("Last signed in").nextSibling?.textContent).toBe("Never");
  });
});
