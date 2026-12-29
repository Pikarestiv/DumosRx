import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";

const { router, storeContext, access } = vi.hoisted(() => ({
  router: { prefetch: vi.fn(), replace: vi.fn(), push: vi.fn() },
  access: { isAdmin: true, keys: ["manage_store_settings"] },
  storeContext: {
    storeProfile: {
      id: "s1",
      name: "Ada Pharmacy",
      store_type: "pharmacy",
      enabled_payment_methods: '["cash"]',
    } as Record<string, unknown>,
    storeType: "pharmacy",
    updateStoreProfile: () => Promise.resolve(),
    theme: "light",
    setTheme: () => {},
    refetch: () => {},
  },
}));

Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }),
});
Element.prototype.scrollIntoView = () => {};

vi.mock("next/navigation", () => ({
  useRouter: () => router,
  useParams: () => ({ tab: "business-info" }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/theme-provider", () => ({ useTheme: () => ({ theme: "light", setTheme: vi.fn() }) }));
vi.mock("@/lib/context/auth-context", () => ({
  useAuth: () => ({
    user: { id: "u1", role: "store_owner", username: "ada" },
    isAdmin: access.isAdmin,
    changePin: () => {},
    isCloudLinked: false,
    permissionGroup: null,
  }),
}));
vi.mock("@/lib/context/store-context", () => ({ useStore: () => storeContext }));
vi.mock("@/lib/hooks/use-feature-gate", () => ({
  useFeatureGate: () => ({
    minimumSyncIntervalMinutes: 15,
    canRemoveBranding: true,
    canAccessLoyaltyProgramPlan: true,
    canCustomizeTheme: true,
    withRestriction: <T,>(fn: T) => fn,
    getUpgradeMessage: () => "Upgrade",
  }),
}));
vi.mock("@/hooks/use-settings-security", () => ({ useSettingsSecurity: () => ({}) }));
vi.mock("@/hooks/use-settings-sync", () => ({ useSettingsSync: () => ({ setIsCloudLinkOpen: () => {} }) }));
vi.mock("@/lib/hooks/use-permissions", () => ({
  hasPermission: (_user: unknown, _group: unknown, key: string) => access.isAdmin || access.keys.includes(key),
  useHasPermission: () => true,
}));
vi.mock("@/components/dashboard/sync-indicator", () => ({ SyncIndicator: () => null }));
vi.mock("@/components/settings/store/contact-specialist-card", () => ({ ContactSpecialistCard: () => null }));
vi.mock("@/components/settings/store/online-storefront-card", () => ({ OnlineStorefrontCard: () => null }));
vi.mock("@/components/settings/cloud-link-dialog", () => ({ CloudLinkDialog: () => null }));
vi.mock("@/components/settings/settings-branch-switcher", () => ({ SettingsBranchSwitcher: () => null }));
vi.mock("@/components/settings/store/tax-currency-section", () => ({ TaxCurrencySection: () => null }));

import SettingsPage from "@/app/(dashboard)/settings/[tab]/settings-client";

function startEditingWithChange() {
  render(<SettingsPage />);
  fireEvent.click(screen.getByRole("button", { name: "Edit business profile" }));
  fireEvent.change(screen.getByLabelText("Address"), { target: { value: "1 Marina" } });
}

const beforeUnloadIsBlocked = () => {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};

beforeEach(() => {
  access.isAdmin = true;
  access.keys = ["manage_store_settings"];
  router.push.mockReset();
  router.replace.mockReset();
  window.location.hash = "";
});

describe("leaving Business Info with unsaved edits", () => {
  it("the back button asks first; Keep editing stays, Discard leaves", () => {
    startEditingWithChange();

    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    const dialog = screen.getByRole("alertdialog");
    expect(within(dialog).getByText("Discard your changes?")).toBeTruthy();
    expect(router.push).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole("button", { name: "Keep editing" }));
    expect((screen.getByLabelText("Address") as HTMLTextAreaElement).value).toBe("1 Marina");
    expect(router.push).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Discard changes" }));
    expect(router.push).toHaveBeenCalledWith("/dashboard");
  });

  it("switching settings tab asks first and switches only after Discard", () => {
    startEditingWithChange();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Stock alerts" }), { button: 0 });
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    expect(router.replace).not.toHaveBeenCalled();

    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Discard changes" }));
    expect(router.replace).toHaveBeenCalledWith("/settings/stock-alerts", { scroll: false });
  });

  it("returns to the saved values after discarding on the way to another tab", () => {
    startEditingWithChange();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Stock alerts" }), { button: 0 });
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Discard changes" }));
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Business info" }), { button: 0 });

    expect(screen.getByRole("button", { name: "+ Add address" })).toBeTruthy();
  });

  it("leaves straight away when nothing was changed", () => {
    render(<SettingsPage />);
    fireEvent.click(screen.getByRole("button", { name: "Edit business profile" }));

    fireEvent.click(screen.getByRole("button", { name: "Back" }));

    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(router.push).toHaveBeenCalledWith("/dashboard");
  });

  it("asks the browser to confirm a reload or close only while there are unsaved edits", () => {
    startEditingWithChange();
    expect(beforeUnloadIsBlocked()).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(beforeUnloadIsBlocked()).toBe(false);
  });
});

describe("who can change the business type", () => {
  it("a staff member with Manage store settings can open the picker", () => {
    access.isAdmin = false;
    render(<SettingsPage />);
    expect(screen.getByRole("button", { name: "Change business type" })).toBeTruthy();
  });

  it("a staff member without Manage store settings never sees the Business Info page or the picker", () => {
    access.isAdmin = false;
    access.keys = [];
    render(<SettingsPage />);
    expect(screen.queryByRole("button", { name: "Change business type" })).toBeNull();
    expect(screen.queryByRole("tab", { name: "Business info" })).toBeNull();
  });
});
