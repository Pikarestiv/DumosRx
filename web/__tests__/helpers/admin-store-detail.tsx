import type { ReactNode } from "react";
import { vi } from "vitest";
import { render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import StoreDetailsPage from "@/app/admin/stores/details/page";
import { StorePageHeader } from "@/components/admin/stores/details/store-page-header";
import { StoreDetailTabs } from "@/components/admin/stores/details/store-detail-tabs";
import { StoreDialogHost } from "@/components/admin/stores/store-dialog-host";
import { useStoreActions, type StoreActions } from "@/hooks/use-store-actions";
import { webApiClient } from "@/lib/api/client";
import type { AdminStoreDetail } from "@/lib/types/admin-store-detail";
import { nav, request, state } from "./admin-stores";

export const detailStore = (over: Partial<AdminStoreDetail> = {}): AdminStoreDetail => ({
  id: "st-1",
  name: "Zobia Pharmacy",
  store_slug: null,
  store_type: "pharmacy",
  address: "14 Sample Street, Owerri",
  phone: "0800 000 0011",
  email: "zobia@example.com",
  location: "Owerri",
  currency: "NGN",
  timezone: "Africa/Lagos",
  vat_percentage: 0,
  pcn_license: null,
  registration_number: null,
  status: "Active",
  suspension_reason: null,
  is_demo: false,
  created_at: "Oct 03, 2026",
  registered_at: "2026-10-03T10:00:00+00:00",
  owner: {
    id: "owner-1",
    name: "Ifeanyi Zobia",
    email: "zobia@example.com",
    phone: "0800 000 0011",
    role: "owner",
    status: "Active",
    last_login_human: "2 weeks ago",
    joined_at: "Oct 03, 2026",
    deletion_requested: false,
  },
  owner_whatsapp: "2348000000011",
  owner_store_count: 1,
  subscription: { plan: "pro", status: "active", is_trial: false, start_date: null, end_date: null, days_remaining: 25 },
  plan_summary: { name: "pro", state: "active", is_trial: false, ends_at: "2027-01-17T10:00:00+00:00", paid_to: "2027-01-17T10:00:00+00:00", billing_cycle: "monthly" },
  account_manager: null,
  account_manager_is_explicit: false,
  sync: { device_id: null, device_label: null, auto_sync_enabled: true, auto_sync_interval: 5, last_sync_at: null, last_sync_human: "Never" },
  storefront: { online_store_enabled: false, store_slug: null, pending_rebuild: false, dirty_since: null },
  payments: {
    paystack_connected: false,
    subaccount_code: null,
    bank_code: null,
    account_number_last4: null,
    require_payment_account: false,
    enabled_payment_methods: ["cash", "card", "transfer", "credit", "mixed"],
  },
  is_archived: false,
  archived_at: null,
  deletion_reason: null,
  counts: { staff: 2, products: 1412, customers: 37, sales: 3098, stock_value: "₦9,480,000" },
  operational_metrics: {
    staff_count: 2,
    device_id: null,
    device_label: null,
    device_count: 1,
    active_sessions: 0,
    inventory: { products: 1412, categories: 36, suppliers: 9, customers: 37 },
    stock_value_raw: 9480000,
    stock_value: "₦9,480,000",
    stock_activity: { movements: 5000, movements_last_window: 600, audits: 2794, audits_last_window: 186, adjustments: 3241, adjustments_last_window: 412 },
    last_active_at: null,
    last_active_human: "Never",
    last_active_by: null,
    activity_last_window: 0,
    sync_health: "Healthy",
  },
  operating_status: {
    key: "selling",
    label: "Selling",
    contact_at: "2026-12-24T09:12:00+00:00",
    last_sale_at: "2026-12-24T09:00:00+00:00",
    stuck_changes: 0,
    computed_at: "2026-12-24T09:30:00+00:00",
  },
  recent_activity: [],
  ...over,
});

export const detail = { store: detailStore(), staff: [] as unknown[], plans: { tiers: { pro: { price_monthly: 8000, price_yearly: 80000, active: true } } } as unknown };

export const systemConfig = vi.spyOn(webApiClient, "getSystemConfig");

export function wireDetail() {
  systemConfig.mockImplementation(() => Promise.resolve(detail.plans));
  request.mockImplementation((url: string) => {
    if (url === `admin/stores/${detail.store.id}`) return Promise.resolve(detail.store as never);
    if (url.startsWith("admin/account-managers")) return Promise.resolve({ data: state.managers } as never);
    if (url.startsWith("admin/users?")) {
      return Promise.resolve({ data: detail.staff, meta: { current_page: 1, last_page: 1, total: detail.staff.length, per_page: 50 } } as never);
    }
    return Promise.reject({ response: { status: 404 } });
  });
}

export function renderStorePage(store: AdminStoreDetail = detailStore()) {
  detail.store = store;
  nav.url = `id=${store.id}`;
  wireDetail();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={client}>
      <StoreDetailsPage />
    </QueryClientProvider>,
  );
}

interface HarnessOptions {
  onChanged?: () => void;
  onPurged?: () => void;
  body?: (actions: StoreActions) => ReactNode;
}

function StoreActionsHarness({ store, onChanged, onPurged, body }: HarnessOptions & { store: AdminStoreDetail }) {
  const actions = useStoreActions(onChanged ?? (() => undefined), onPurged);
  return (
    <>
      <StorePageHeader store={store} actions={actions} />
      {body?.(actions)}
      <StoreDialogHost {...actions.dialogHost} />
    </>
  );
}

export function renderWithStoreActions(store: AdminStoreDetail, options: HarnessOptions = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={client}>
      <StoreActionsHarness store={store} {...options} />
    </QueryClientProvider>,
  );
}

function TabsHarness({ store }: { store: AdminStoreDetail }) {
  const actions = useStoreActions(() => undefined);
  return <StoreDetailTabs store={store} actions={actions} />;
}

export function renderTabs(store: AdminStoreDetail) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={client}>
      <TabsHarness store={store} />
    </QueryClientProvider>,
  );
}
