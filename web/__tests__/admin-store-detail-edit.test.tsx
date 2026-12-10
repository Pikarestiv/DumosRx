import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const { requestMock, viewerRole } = vi.hoisted(() => ({
  requestMock: vi.fn(),
  viewerRole: { value: "super_admin" as string },
}));

vi.mock("@/lib/api/client", () => ({
  webApiClient: {
    request: requestMock,
    post: vi.fn(),
  },
}));

vi.mock("@/lib/store/use-admin-auth-store", () => ({
  checkIsSuperAdmin: (role?: string | null) => role === "super_admin",
  useAdminAuthStore: (selector: (s: { user: { role: string } }) => unknown) =>
    selector({ user: { role: viewerRole.value } }),
}));

vi.mock("@/hooks/use-platform-role-options", () => ({
  usePlatformRoleOptions: () => [{ value: "platform_admin", label: "Platform Admin", description: "" }],
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StoreOwnerCard, StoreProfileCard } from "@/components/admin/stores/details/store-detail-sections";
import type { AdminStoreDetail } from "@/lib/types/admin";

function makeStore(overrides: Partial<AdminStoreDetail> = {}): AdminStoreDetail {
  return {
    id: "store-1",
    name: "Old Pharmacy",
    store_slug: "old-pharmacy",
    store_type: "pharmacy",
    address: "10 Old St",
    phone: "08000000001",
    email: "shop@example.com",
    location: "Lagos",
    currency: "NGN",
    timezone: "Africa/Lagos",
    vat_percentage: 7.5,
    pcn_license: "PCN-001",
    registration_number: "RC-001",
    status: "Active",
    suspension_reason: null,
    is_demo: false,
    created_at: "Dec 01, 2026",
    owner: {
      id: "owner-1",
      name: "Ada Okafor",
      first_name: "Ada",
      last_name: "Okafor",
      email: "ada@example.com",
      phone: "08012345678",
      role: "store_owner",
      status: "Active",
      last_login_human: "2 hours ago",
      joined_at: "Dec 01, 2026",
      deletion_requested: false,
    },
    subscription: null,
    account_manager: null,
    account_manager_is_explicit: false,
    sync: {
      device_id: "DRX-1",
      device_label: "Front Till",
      auto_sync_enabled: true,
      auto_sync_interval: 5,
      last_sync_at: null,
      last_sync_human: "Never",
    },
    storefront: {
      online_store_enabled: false,
      store_slug: "old-pharmacy",
      brand_slug: null,
      branch_slug: null,
      pending_rebuild: false,
      dirty_since: null,
      theme: "default",
      available_themes: ["default"],
      owner_style_enabled: false,
      locale: "en",
      enabled_locales: ["en"],
      accent: null,
      tagline: null,
      whatsapp: null,
      pickup_minutes: null,
      payment_instructions: null,
      delivery_available: false,
      delivery_note: null,
      pay_on_delivery: false,
      show_services: false,
      opening_hours: null,
      logo_url: null,
    },
    payments: {
      paystack_connected: false,
      subaccount_code: null,
      bank_code: null,
      account_number_last4: null,
      require_payment_account: false,
      enabled_payment_methods: [],
    },
    is_archived: false,
    archived_at: null,
    deletion_reason: null,
    counts: { staff: 0, products: 0, customers: 0, sales: 0, stock_value: "₦0" },
    operational_metrics: {
      staff_count: 0,
      device_id: "DRX-1",
      device_label: "Front Till",
      device_count: 1,
      active_sessions: 0,
      inventory: { products: 0, categories: 0, suppliers: 0, customers: 0 },
      stock_value_raw: 0,
      stock_value: "₦0",
      stock_activity: { movements: 0, movements_last_window: 0, audits: 0, audits_last_window: 0 },
      last_active_at: null,
      last_active_human: "Never",
      last_active_by: null,
      activity_last_window: 0,
      sync_health: "healthy",
    },
    recent_activity: [],
    ...overrides,
  };
}

function renderCards(store = makeStore()) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <StoreProfileCard store={store} />
      <StoreOwnerCard store={store} />
    </QueryClientProvider>,
  );
}

describe("Admin Store Details Profile & Owner Editing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    viewerRole.value = "super_admin";
    requestMock.mockResolvedValue({});
  });

  it("hides Edit Profile and Edit Owner controls for non-super-admin viewers", () => {
    viewerRole.value = "platform_admin";
    renderCards();

    expect(screen.queryByRole("button", { name: /edit profile/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /edit owner/i })).toBeNull();
  });

  it("lets a super_admin edit Store Profile sending only changed fields via PUT admin/stores/{id}", async () => {
    renderCards();

    fireEvent.click(screen.getByRole("button", { name: /edit profile/i }));
    fireEvent.change(screen.getByLabelText(/store name/i), { target: { value: "Bistro Central" } });
    fireEvent.change(screen.getByLabelText(/^location$/i), { target: { value: "Douala" } });
    fireEvent.change(screen.getByLabelText(/vat/i), { target: { value: "19.25" } });
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));

    await waitFor(() =>
      expect(requestMock).toHaveBeenCalledWith("admin/stores/store-1", {
        method: "PUT",
        body: {
          name: "Bistro Central",
          location: "Douala",
          vat_percentage: 19.25,
        },
      }),
    );
  });

  it("lets a super_admin edit Owner Account without exposing or sending role via PUT admin/users/{id}", async () => {
    renderCards();

    fireEvent.click(screen.getByRole("button", { name: /edit owner/i }));
    expect(screen.queryByLabelText(/^role$/i)).toBeNull();

    fireEvent.change(screen.getByLabelText(/first name/i), { target: { value: "Adaobi" } });
    fireEvent.change(screen.getByLabelText(/^phone$/i), { target: { value: "08077776666" } });
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));

    await waitFor(() =>
      expect(requestMock).toHaveBeenCalledWith("admin/users/owner-1", {
        method: "PUT",
        body: {
          first_name: "Adaobi",
          phone: "08077776666",
        },
      }),
    );
  });

  it("allows editing other profile fields when legacy store_type is retail", async () => {
    renderCards(makeStore({ store_type: "retail" }));

    fireEvent.click(screen.getByRole("button", { name: /edit profile/i }));
    fireEvent.change(screen.getByLabelText(/store name/i), { target: { value: "Updated Retail Store" } });
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));

    await waitFor(() =>
      expect(requestMock).toHaveBeenCalledWith("admin/stores/store-1", {
        method: "PUT",
        body: {
          name: "Updated Retail Store",
        },
      }),
    );
  });
});
