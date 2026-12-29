import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act, render, screen, within } from "@testing-library/react";

let pathname = "/dashboard";
let isDesktop = true;
let switcherRenders = 0;

vi.mock("next/navigation", () => ({
  usePathname: () => pathname,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
}));

vi.mock("@/lib/context/auth-context", () => ({
  useAuth: () => ({
    user: { id: "u1", first_name: "Ada", role: "store_owner" },
    canManageStockBatch: true,
    isAdmin: true,
    permissionGroup: null,
  }),
}));

vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({ storeProfile: { id: "s1", name: "Store A" }, availableStores: [], activeStoreId: "s1", switchStore: vi.fn() }),
}));

vi.mock("@/lib/context/inventory-audit-context", () => ({
  useInventoryAudit: () => ({ setIsAuditing: vi.fn() }),
}));

vi.mock("@/lib/hooks/use-feature-gate", () => ({
  useFeatureGate: () => ({ canManageMultiStore: false }),
}));

vi.mock("@/hooks/use-media-query", () => ({
  useMediaQuery: (query: string) => (query.includes("min-width") ? isDesktop : !isDesktop),
}));

vi.mock("@/lib/hooks/use-hydrated", () => ({ useHydrated: () => true }));

vi.mock("@/components/dashboard/sync-indicator", () => ({
  SyncIndicator: ({ variant }: { variant?: string }) =>
    variant === "badge" ? <button type="button" data-testid="sync-badge">Sync</button> : <div data-testid="sync-pill" />,
}));
vi.mock("@/components/assistant/assistant-launcher", () => ({ AssistantLauncher: () => null }));
vi.mock("@/components/dashboard/notification-bell", () => ({ NotificationBell: () => null }));
vi.mock("@/components/dashboard/user-nav", () => ({ UserNav: () => null }));
vi.mock("@/components/dashboard/user-profile-badge", () => ({ UserProfileBadge: () => null }));
vi.mock("@/components/dashboard/header-store-switcher", () => ({
  HeaderStoreSwitcher: () => {
    switcherRenders += 1;
    return <span>Store A</span>;
  },
}));

import { DashboardHeader } from "@/components/dashboard/dashboard-header";
import { SettingsHeader } from "@/app/(dashboard)/settings/[tab]/settings-header";

describe("DashboardHeader layout", () => {
  beforeEach(() => {
    pathname = "/dashboard";
    isDesktop = true;
    switcherRenders = 0;
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows New Sale and exactly one sync badge on desktop", () => {
    render(<DashboardHeader />);
    expect(screen.getByRole("button", { name: /New Sale/i })).toBeTruthy();
    expect(screen.getAllByTestId("sync-badge")).toHaveLength(1);
    expect(screen.queryByTestId("sync-pill")).toBeNull();
  });

  it("drops New Sale on a phone and puts the one sync badge beside the greeting", () => {
    isDesktop = false;
    render(<DashboardHeader />);
    expect(screen.queryByRole("button", { name: /New Sale/i })).toBeNull();
    const badges = screen.getAllByTestId("sync-badge");
    expect(badges).toHaveLength(1);
    const greetingRow = screen.getByText(/^Good (morning|afternoon|evening),$/).closest("[data-header-heading-row]") as HTMLElement;
    expect(within(greetingRow).getByTestId("sync-badge")).toBe(badges[0]);
  });

  it("keeps a page's own action on a phone", () => {
    isDesktop = false;
    pathname = "/customers";
    render(<DashboardHeader />);
    expect(screen.getByRole("button", { name: /Add Customer/i })).toBeTruthy();
    expect(screen.getAllByTestId("sync-badge")).toHaveLength(1);
  });

  it("ticks the clock without re-rendering the rest of the header", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 29, 14, 0, 0));
    render(<DashboardHeader />);
    const before = switcherRenders;
    act(() => {
      vi.advanceTimersByTime(3 * 60_000);
    });
    expect(screen.getByText(/02:03|14:03/)).toBeTruthy();
    expect(switcherRenders).toBe(before);
  });

  it("gives settings pages, which have no dashboard header, the same single sync badge in their own header", () => {
    render(<SettingsHeader title="Receipts" onBack={vi.fn()} showBadge />);
    expect(screen.getAllByTestId("sync-badge")).toHaveLength(1);
  });
});
