import { vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import StoresManagement from "@/app/admin/stores/page";
import { webApiClient } from "@/lib/api/client";
import { useAdminAuthStore } from "@/lib/store/use-admin-auth-store";
import type { AdminStoreListMeta, AdminStoreSummary } from "@/lib/types/admin";
import { nav } from "./nav-mock";

export { nav };

export const storeRow = (over: Partial<AdminStoreSummary> = {}): AdminStoreSummary => ({
  id: "st-1",
  name: "Zobia Pharmacy",
  location: "Owerri",
  owner: "Ifeanyi Zobia",
  owner_phone: "0800 000 0011",
  email: "ifeanyi@example.com",
  plan: "pro",
  status: "Active",
  date: "Jan 02, 2026",
  currency: "NGN",
  stores: 1,
  is_demo: false,
  is_archived: false,
  sales_30d_count: 1248,
  products_count: 1412,
  sales_30d_amount: "₦3,214,500",
  stock_at_cost: "₦9,480,000",
  subscription: { name: "pro", state: "active", is_trial: false, ends_at: "2027-01-17T10:00:00+00:00", overdue_days: null },
  operating_status: {
    key: "sync_failing",
    label: "Sync failing",
    display_label: "Sync failing",
    needs_rank: 1,
    contact_at: "2026-12-24T09:12:00+00:00",
    last_sale_at: "2026-12-24T09:00:00+00:00",
    stuck_changes: 214,
    computed_at: "2026-12-24T09:30:00+00:00",
  },
  ...over,
});

export const fullMeta = (over: Partial<AdminStoreListMeta> = {}): AdminStoreListMeta => ({
  current_page: 1,
  last_page: 1,
  total: 10,
  per_page: 10,
  owner_count: 9,
  tab_counts: { all: 10, need_you: 3, trial: 2, test: 2, archived: 0 },
  status_counts: { sync_failing: 1, offline: 1, setting_up: 1, quiet: 1, selling: 6, unknown: 0, need_you: 3, suspended: 0 },
  totals: {
    store_count: 10,
    sales_30d_by_currency: { NGN: 24273400, XAF: 6318000 },
    stock_at_cost_by_currency: { NGN: 71870000, XAF: 31640000 },
  },
  ...over,
});

export const state = {
  rows: [storeRow()] as AdminStoreSummary[],
  meta: fullMeta() as AdminStoreListMeta,
  fail: false,
  managers: [{ id: "mgr-1", name: "Chidi Manager", email: "c@x.com", phone: null, role: "platform_admin" }],
};

export const request = vi.spyOn(webApiClient, "request");

export const storeListUrls = () =>
  request.mock.calls.map((c) => String(c[0])).filter((u) => u.startsWith("admin/stores?"));

export const lastListQuery = () => new URL(`https://x/${storeListUrls().at(-1)}`).searchParams;

export function wireStores() {
  request.mockImplementation((url: string) => {
    if (url.startsWith("admin/account-managers")) return Promise.resolve({ data: state.managers } as never);
    if (url.startsWith("admin/stores/export")) {
      return Promise.resolve({ rows: state.rows, meta: { current_page: 1, last_page: 1, total: state.rows.length, per_page: 50 } } as never);
    }
    if (url.startsWith("admin/stores?")) {
      if (state.fail) return Promise.reject({ response: { status: 500, data: { message: "SQLSTATE secret" } } });
      return Promise.resolve({ data: state.rows, meta: state.meta } as never);
    }
    return Promise.reject({ response: { status: 404 } });
  });
}

export const asAdmin = (role: string, effective_permissions: string[] = []) =>
  useAdminAuthStore.setState({
    user: { id: "u1", email: "a@b.c", first_name: "A", last_name: "B", role, effective_permissions } as never,
  });

export function resetStores() {
  request.mockReset();
  state.rows = [storeRow()];
  state.meta = fullMeta();
  state.fail = false;
  nav.url = "";
  asAdmin("super_admin");
  wireStores();
}

export function renderStores() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={client}>
      <StoresManagement />
    </QueryClientProvider>,
  );
}

export const tableMenuTrigger = async (storeName = "Zobia Pharmacy") =>
  within(await screen.findByRole("table")).getByRole("button", { name: `Actions for ${storeName}` });

export const cardMenuTrigger = async (storeName = "Zobia Pharmacy") =>
  within(await screen.findByRole("list", { name: "Stores" })).getByRole("button", { name: `Actions for ${storeName}` });
