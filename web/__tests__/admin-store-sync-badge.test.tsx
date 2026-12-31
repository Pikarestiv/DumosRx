import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, screen, within } from "@testing-library/react";
import { webApiClient } from "@/lib/api/client";
import { useForgetSyncDeviceMutation } from "@/lib/api/admin-hooks-sync";
import { detailStore, renderTabs, renderWithStoreActions } from "./helpers/admin-store-detail";
import { useAdminAuthStore } from "@/lib/store/use-admin-auth-store";
import type { AdminStoreDetail, AdminStoreSyncState } from "@/lib/types/admin";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams("?id=store-1"),
}));

vi.mock("@/components/admin/stores/details/store-overview-tab", () => ({
  StoreOverviewTab: () => <div>Overview body</div>,
}));

Element.prototype.scrollIntoView = vi.fn();

function syncState(overrides: Partial<AdminStoreSyncState>): AdminStoreSyncState {
  return {
    level: "agrees",
    tone: "green",
    label: "Agrees",
    badge: null,
    counts: {},
    contact_at: "2026-12-24T11:00:00+00:00",
    last_sync_at: "2026-12-24T11:00:00+00:00",
    table_check_blind_spot: true,
    ...overrides,
  };
}

function storeWith(state?: AdminStoreSyncState, syncHealth = "Healthy"): AdminStoreDetail {
  return {
    id: "store-1",
    name: "Cynthia Pharmacy",
    currency: "NGN",
    sync: { last_sync_human: "2 minutes ago", device_id: "DRX-1", device_label: "Front till" },
    operational_metrics: {
      staff_count: 2,
      device_id: "DRX-1",
      device_label: "Front till",
      device_count: 1,
      active_sessions: 1,
      inventory: { products: 3, categories: 1, suppliers: 0, customers: 0 },
      stock_value_raw: 0,
      stock_value: "₦0",
      stock_activity: { movements: 0, movements_last_window: 0, audits: 0, audits_last_window: 0 },
      last_active_at: null,
      last_active_human: "Never",
      last_active_by: null,
      activity_last_window: 0,
      sync_health: syncHealth,
      ...(state ? { sync_state: state } : {}),
    },
  } as unknown as AdminStoreDetail;
}

function signInWith(permissions: string[]) {
  useAdminAuthStore.setState({
    user: { id: "admin-1", role: "platform_admin", effective_permissions: permissions } as never,
  });
}

beforeEach(() => signInWith(["view_platform_data", "view_platform_health"]));

describe("Sync tab badge from the server sync state", () => {
  it("shows the server's stuck badge in red and announces the level", () => {
    renderTabs(storeWith(syncState({ level: "stuck", tone: "red", label: "Changes stuck", badge: "214 stuck" })));

    const tab = screen.getByRole("tab", { name: "Sync 214 stuck" });
    expect(within(tab).getByText("214 stuck")).toHaveClass("bg-rose-50");
    expect(screen.getByRole("status")).toHaveTextContent("Sync: Changes stuck, 214 stuck");
  });

  it("shows an amber badge for devices that differ", () => {
    renderTabs(storeWith(syncState({ level: "differs", tone: "amber", label: "Differs", badge: "4 differ" })));

    expect(within(screen.getByRole("tab", { name: "Sync 4 differ" })).getByText("4 differ")).toHaveClass("bg-amber-50");
  });

  it("shows no badge when every device agrees", () => {
    renderTabs(storeWith(syncState({})));

    expect(screen.getByRole("tab", { name: "Sync" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Sync: Agrees");
  });

  it("shows no badge and announces nothing when an older server sends no sync state", () => {
    renderTabs(storeWith());

    expect(screen.getByRole("tab", { name: "Sync" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("");
  });

  it("offers no Sync tab and no badge without view_platform_health", () => {
    signInWith(["view_platform_data"]);
    renderTabs(storeWith(syncState({ level: "stuck", tone: "red", label: "Changes stuck", badge: "214 stuck" })));

    expect(screen.queryByRole("tab", { name: /Sync/ })).not.toBeInTheDocument();
    expect(screen.queryByText("214 stuck")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("");
  });
});

describe("Sync health on the store page", () => {
  it("lives in the header's status chip, from the same server function, with no separate Sync Health field", () => {
    const store = {
      ...storeWith(syncState({ level: "stuck", tone: "red", label: "Changes stuck", badge: "214 stuck" }), "Healthy"),
      ...detailStore({ operating_status: { key: "sync_failing", label: "Sync failing", contact_at: null, last_sale_at: null, stuck_changes: 214, computed_at: "2026-12-24T11:00:00+00:00" } }),
    };
    renderWithStoreActions(store);

    expect(within(screen.getByRole("banner")).getByText("Sync failing")).toBeInTheDocument();
    expect(screen.queryByText("Sync Health")).not.toBeInTheDocument();
    expect(screen.queryByText("Healthy")).not.toBeInTheDocument();
  });
});

describe("removing a stopped device from the Sync tab", () => {
  it("refetches the store detail so the badge reflects the server's new sync state", async () => {
    const request = vi.spyOn(webApiClient, "request").mockResolvedValue({ deleted: { queue: 1, stock: 1, table: 1 } } as never);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    client.setQueryData(["admin-store-detail", "store-1", "admin-1"], storeWith(syncState({ badge: "1 differ" })));
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useForgetSyncDeviceMutation("store-1"), { wrapper });

    await act(() => result.current.mutateAsync("DRX-OLD"));

    expect(request).toHaveBeenCalledWith("admin/stores/store-1/sync-devices/DRX-OLD", { method: "DELETE" });
    expect(client.getQueryState(["admin-store-detail", "store-1", "admin-1"])?.isInvalidated).toBe(true);
    request.mockRestore();
  });
});
