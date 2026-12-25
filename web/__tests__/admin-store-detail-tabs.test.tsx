import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderTabs } from "./helpers/admin-store-detail";
import type { AdminStoreDetail } from "@/lib/types/admin";
import type { StoreStockDivergence, StoreTableAgreement } from "@/lib/types/admin-platform";

const { nav, sync } = vi.hoisted(() => ({
  nav: { replace: vi.fn(), push: vi.fn(), search: "?id=store-1" },
  sync: {
    table: { data: undefined, isLoading: true, isError: false } as {
      data?: StoreTableAgreement;
      isLoading: boolean;
      isError: boolean;
    },
    stock: { data: undefined, isLoading: true, isError: false } as {
      data?: StoreStockDivergence;
      isLoading: boolean;
      isError: boolean;
    },
    healthCalls: 0,
    queueCalls: 0,
    commandCalls: 0,
  },
}));


vi.mock("@/lib/store/use-admin-auth-store", () => ({
  useAdminAuthStore: () => ({ user: { role: "super_admin" } }),
  checkIsSuperAdmin: (role?: string) => role === "super_admin",
  checkHasPermission: () => true,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: nav.replace, push: nav.push }),
  useSearchParams: () => new URLSearchParams(nav.search),
}));

const idle = { data: undefined, isLoading: false, isError: false };

vi.mock("@/lib/api/admin-hooks-sync", () => ({
  useStoreTableAgreement: () => sync.table,
  useStoreStockDivergence: () => sync.stock,
  useAdminStoreSyncHealth: () => {
    sync.healthCalls += 1;
    return idle;
  },
  useStoreQueueState: () => {
    sync.queueCalls += 1;
    return idle;
  },
  useStoreSyncCommands: () => {
    sync.commandCalls += 1;
    return idle;
  },
  useIssueSyncCommandMutation: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteStockReportMutation: () => ({ mutate: vi.fn(), isPending: false }),
  useSetDeviceNicknameMutation: () => ({ mutate: vi.fn(), isPending: false }),
  syncReasonLabel: () => null,
  SYNC_COMMANDS_KEY: "admin-store-sync-commands",
}));

vi.mock("@/components/admin/stores/details/store-overview-tab", () => ({
  StoreOverviewTab: () => <div>Overview body</div>,
}));

vi.mock("@/components/admin/stores/details/store-details-tab", () => ({
  StoreDetailsTab: () => <div>Details body</div>,
}));

vi.mock("@/components/admin/stores/details/store-activity-tab", () => ({
  StoreActivityTab: () => <div>Activity body</div>,
}));

const store = {
  id: "store-1",
  name: "Cynthia Pharmacy",
  currency: "NGN",
  sync: {
    last_sync_human: "2 minutes ago",
    auto_sync_enabled: true,
    interval: 5,
    device_id: "DRX-1",
    device_label: "Front till",
  },
} as unknown as AdminStoreDetail;

Element.prototype.scrollIntoView = vi.fn();

beforeEach(() => {
  nav.replace.mockClear();
  nav.push.mockClear();
  nav.search = "?id=store-1";
  sync.table = { data: undefined, isLoading: true, isError: false };
  sync.stock = { data: undefined, isLoading: true, isError: false };
  sync.healthCalls = 0;
  sync.queueCalls = 0;
  sync.commandCalls = 0;
});

describe("StoreDetailTabs", () => {
  it("opens on Overview with no tab param, and shows only that tab's body", () => {
    renderTabs(store);

    expect(screen.getByRole("tab", { name: /Overview/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByText("Overview body")).toBeInTheDocument();
    expect(screen.queryByText("Activity body")).not.toBeInTheDocument();
  });

  it("defers the Sync tab's own queries until the tab is opened", async () => {
    renderTabs(store);

    expect(sync.healthCalls).toBe(0);
    expect(sync.queueCalls).toBe(0);
    expect(sync.commandCalls).toBe(0);

    await userEvent.click(screen.getByRole("tab", { name: /Sync/ }));

    expect(nav.replace).toHaveBeenCalledWith("/admin/stores/details/?id=store-1&tab=sync", {
      scroll: false,
    });
  });

  it("mounts the Sync tab's panels, and its queries, for a sync deep link", () => {
    nav.search = "?id=store-1&tab=sync";
    renderTabs(store);

    expect(screen.getByRole("tab", { name: /Sync/ })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("Device Table Agreement")).toBeInTheDocument();
    expect(screen.getByText("Sync Settings")).toBeInTheDocument();
    expect(sync.healthCalls).toBeGreaterThan(0);
    expect(sync.queueCalls).toBeGreaterThan(0);
  });

  it("replaces rather than pushes, and drops the param when returning to Overview", async () => {
    nav.search = "?id=store-1&tab=activity";
    renderTabs(store);

    expect(screen.getByText("Activity body")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("tab", { name: /Overview/ }));

    expect(nav.push).not.toHaveBeenCalled();
    expect(nav.replace).toHaveBeenCalledWith("/admin/stores/details/?id=store-1", {
      scroll: false,
    });
  });

  it("opens the Details tab from a details deep link and lists five tabs in the designed order", () => {
    nav.search = "?id=store-1&tab=details";
    renderTabs(store);

    expect(screen.getByRole("tab", { name: "Details" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("Details body")).toBeInTheDocument();
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Overview", "Storefront", "Sync", "Activity", "Details"]);
  });
});
