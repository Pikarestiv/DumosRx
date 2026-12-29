import { vi } from "vitest";
import { render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import UsersPage from "@/app/admin/users/page";
import { webApiClient } from "@/lib/api/client";
import { useAdminAuthStore } from "@/lib/store/use-admin-auth-store";
import type { AdminUser, AdminUserDetail, AdminUsersMeta, AdminUserStore } from "@/lib/types/admin";
import { nav } from "./nav-mock";

export { nav };

export const storeStatus = (key: string, label: string, over: Partial<NonNullable<AdminUserStore["status"]>> = {}) => ({
  key,
  label,
  display_label: label,
  needs_rank: key === "sync_failing" ? 1 : 5,
  contact_at: "2026-12-24T09:12:00+00:00",
  last_sale_at: "2026-12-24T09:00:00+00:00",
  computed_at: "2026-12-24T09:30:00+00:00",
  ...over,
});

export const ownerRow = (over: Partial<AdminUser> = {}): AdminUser => ({
  id: "u-zobia",
  name: "Ifeanyi Zobia",
  first_name: "Ifeanyi",
  last_name: "Zobia",
  email: "zobia@example.com",
  phone: "0800 000 0011",
  role: "Store Owner",
  role_slug: "store_owner",
  store: "Zobia Pharmacy",
  store_id: "st-1",
  is_store_owner: true,
  status: "Active",
  last_login_at: "2026-12-10T10:00:00+00:00",
  created_at: "2026-10-03T09:00:00+00:00",
  owner_whatsapp: "2348000000011",
  stores: [{ id: "st-1", name: "Zobia Pharmacy", location: "Owerri", status: storeStatus("sync_failing", "Sync failing") }],
  store_count: 1,
  looks_after: 0,
  is_self: false,
  ...over,
});

export const teamRow = (over: Partial<AdminUser> = {}): AdminUser => ({
  id: "u-chuka",
  name: "Chuka Anene",
  first_name: "Chuka",
  last_name: "Anene",
  email: "chuka@example.com",
  phone: "0800 000 0021",
  role: "Platform Admin",
  role_slug: "platform_admin",
  store: "Platform Admin",
  store_id: null,
  is_store_owner: false,
  status: "Active",
  last_login_at: "2026-10-20T10:00:00+00:00",
  created_at: "2026-09-18T09:00:00+00:00",
  owner_whatsapp: null,
  stores: [],
  store_count: 0,
  looks_after: 2,
  is_self: false,
  ...over,
});

export const usersMeta = (over: Partial<AdminUsersMeta> = {}): AdminUsersMeta => ({
  current_page: 1,
  last_page: 1,
  total: 9,
  per_page: 50,
  counts: { owners: 9, platform: 4, everyone: 9, never: 1, stale_30d: 1 },
  ...over,
});

export const ROLES = [
  { id: 1, name: "Super Admin", slug: "super_admin", is_system: true, permissions: [], user_count: 1 },
  { id: 2, name: "Platform Admin", slug: "platform_admin", is_system: true, permissions: ["view_platform_data", "create_accounts", "grant_trials"], user_count: 2 },
  { id: 3, name: "Agent", slug: "agent", is_system: true, permissions: ["create_accounts", "send_notifications"], user_count: 1 },
];

export const usersState = {
  owners: [ownerRow()] as AdminUser[],
  team: [teamRow()] as AdminUser[],
  meta: usersMeta() as AdminUsersMeta | undefined,
  detail: null as AdminUserDetail | null,
  detailStatus: 200,
};

export const request = vi.spyOn(webApiClient, "request");

export const calls = (prefix: string) => request.mock.calls.filter((call) => String(call[0]).startsWith(prefix));
export const listQuery = () => new URLSearchParams(String(calls("admin/users?").at(-1)?.[0] ?? "").split("?")[1]);

export function wireUsers() {
  request.mockImplementation((url: string, options?: { method?: string }) => {
    if (options?.method && options.method !== "GET") return Promise.resolve({} as never);
    if (url.startsWith("admin/roles")) return Promise.resolve({ roles: ROLES } as never);
    if (url.startsWith("admin/users?")) {
      const team = url.includes("account_type=platform");
      return Promise.resolve({ data: team ? usersState.team : usersState.owners, meta: usersState.meta } as never);
    }
    if (url.startsWith("admin/users/") && !url.includes("/", "admin/users/".length)) {
      if (usersState.detailStatus !== 200) return Promise.reject({ response: { status: usersState.detailStatus } });
      const id = decodeURIComponent(url.slice("admin/users/".length));
      const found = usersState.detail ?? [...usersState.owners, ...usersState.team].find((user) => user.id === id);
      return found ? Promise.resolve({ data: found } as never) : Promise.reject({ response: { status: 404 } });
    }
    return Promise.reject({ response: { status: 404 } });
  });
}

export const asViewer = (role: string, effective_permissions: string[] = [], id = "viewer-1") =>
  useAdminAuthStore.setState({ user: { id, email: "v@dumosrx.com", first_name: "Vi", last_name: "Ewer", role, effective_permissions } as never });

export function resetUsers() {
  request.mockReset();
  usersState.owners = [ownerRow()];
  usersState.team = [teamRow()];
  usersState.meta = usersMeta();
  usersState.detail = null;
  usersState.detailStatus = 200;
  nav.url = "";
  nav.pushes = [];
  asViewer("super_admin");
  wireUsers();
}

export function renderUsers() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={client}>
      <UsersPage />
    </QueryClientProvider>,
  );
}

export function preparePointer() {
  Element.prototype.hasPointerCapture = Element.prototype.hasPointerCapture || (() => false);
  Element.prototype.scrollIntoView = Element.prototype.scrollIntoView || (() => {});
}
