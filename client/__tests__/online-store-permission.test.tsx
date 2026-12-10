import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

// manage_online_store is the storefront slice of the Store & Settings category, and it deliberately cuts ACROSS two tabs r…
// Rationale: docs/CLIENT_COMMENTS.md#block-__tests__-online-store-permission-test-tsx-L4

const hasPermission = vi.fn((_key: string) => true);

// jsdom has no matchMedia; components/ui/tooltip.tsx reads it on mount.
Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }),
});

vi.mock("@/lib/hooks/use-permissions", () => ({
  useHasPermission: (key: string) => hasPermission(key),
}));
vi.mock("@/lib/constants", () => ({
  STOREFRONT_BASE_URL: "https://shop.example",
}));
vi.mock("@/components/settings/store/storefront-appearance", () => ({
  StorefrontAppearance: () => <div>storefront-appearance</div>,
}));
vi.mock("@/components/settings/store/payment-settings-card", () => ({
  PaymentSettingsCard: () => <div>payment-settings-card</div>,
}));
vi.mock("@/components/settings/store/payment-accounts-card", () => ({
  PaymentAccountsCard: () => <div>payment-accounts-card</div>,
}));
vi.mock("@/components/settings/store/online-payments-section", () => ({
  OnlinePaymentsSection: () => <div>online-payments-section</div>,
}));

vi.mock("@/lib/context/auth-context", () => ({
  useAuth: () => ({ user: { id: "u1", role: "store_owner" } }),
}));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}));
vi.mock("@/lib/hooks/use-feature-gate", () => ({
  useFeatureGate: () => ({
    withRestriction: <T extends (...args: never[]) => unknown>(fn: T) => fn,
    getUpgradeMessage: (_f: string, fallback?: string) => fallback ?? "",
    storefrontEntitlements: { storefront_enabled: true, checkout_paystack: true, rebuild_mode: "scheduled" },
  }),
}));

import { OnlineStorefrontCard } from "@/components/settings/store/online-storefront-card";
import { StoreSettingsGroup } from "@/components/settings/store/store-settings-group";
import { PaymentMethodsPanel } from "@/app/(dashboard)/settings/[tab]/panels/payment-methods-panel";
import { OnlineStorePanel } from "@/app/(dashboard)/settings/[tab]/panels/online-store-panel";
import type { SettingsState } from "@/hooks/use-settings";

function deny(...denied: string[]) {
  hasPermission.mockImplementation((key: string) => !denied.includes(key));
}

const storeProfileProps = {
  storeType: "general" as const,
  pcn: { value: "", onChange: vi.fn(), isEditing: false, onOpen: vi.fn(), onCancel: vi.fn(), onSave: vi.fn() },
  loyalty: { checked: false, onChange: vi.fn() },
  showSaved: false,
};

const storefrontProps = {
  localStoreSlug: "my-store",
  onlineStoreEnabled: true,
};

const panelProps = {
  storeProfile: { id: "s1", name: "Store" },
} as unknown as SettingsState;

describe("manage_online_store", () => {
  beforeEach(() => {
    hasPermission.mockReset();
    hasPermission.mockImplementation(() => true);
  });

  it("checks the key specifically in the Online Storefront card", () => {
    render(<OnlineStorefrontCard {...storefrontProps} />);
    expect(hasPermission).toHaveBeenCalledWith("manage_online_store");
  });

  it("hides the whole Online Storefront card without the key", () => {
    deny("manage_online_store");
    const { container } = render(<OnlineStorefrontCard {...storefrontProps} />);
    expect(container.textContent).toBe("");
  });

  it("tells the owner where their live online store is, with copy and open actions", () => {
    render(<OnlineStorefrontCard {...storefrontProps} />);

    expect(screen.getByText("Live")).toBeTruthy();
    expect(screen.getByText("https://shop.example/my-store")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open your online store" }).getAttribute("href")).toBe("https://shop.example/my-store");
    expect(screen.getByRole("button", { name: "Copy link" })).toBeTruthy();
  });

  it("copies the full link", () => {
    const writeText = vi.fn();
    Object.assign(navigator, { clipboard: { writeText } });
    render(<OnlineStorefrontCard {...storefrontProps} />);

    fireEvent.click(screen.getByRole("button", { name: "Copy link" }));

    expect(writeText).toHaveBeenCalledWith("https://shop.example/my-store");
  });

  it("offers no way to edit the address or switch the store on and off", () => {
    render(<OnlineStorefrontCard {...storefrontProps} />);

    expect(screen.queryByRole("switch")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("button", { name: /edit/i })).toBeNull();
    expect(screen.queryByRole("button", { name: "Save Changes" })).toBeNull();
  });

  it("says the address exists but the store is not switched on yet, and to contact the account manager", () => {
    render(<OnlineStorefrontCard {...storefrontProps} onlineStoreEnabled={false} />);

    expect(screen.getByText(/isn't switched on yet/i)).toBeTruthy();
    expect(screen.getByText("https://shop.example/my-store")).toBeTruthy();
    expect(screen.getByText("Not live")).toBeTruthy();
    expect(screen.getAllByText(/account manager switches the store on/i)).toHaveLength(1);
    expect(screen.getByRole("link", { name: /contact account manager/i }).getAttribute("href")).toBe("/settings/help-support#contact-specialist");
    expect(screen.queryByText("storefront-appearance")).toBeNull();
    expect(screen.queryByRole("link", { name: "Open your online store" })).toBeNull();
  });

  it("says the store is not set up, and to contact the account manager, when there is no address", () => {
    render(<OnlineStorefrontCard {...storefrontProps} localStoreSlug="  " />);

    expect(screen.getByText(/isn't set up yet/i)).toBeTruthy();
    expect(screen.getByText(/contact your account manager/i)).toBeTruthy();
    expect(screen.queryByText("storefront-appearance")).toBeNull();
    expect(screen.queryByRole("button", { name: "Copy link" })).toBeNull();
  });

  it("embeds the look controls only once the store is live, so the contact message is never shown twice", () => {
    const live = render(<OnlineStorefrontCard {...storefrontProps} />);
    expect(screen.getByText("storefront-appearance")).toBeTruthy();
    expect(screen.queryByText(/account manager switches the store on/i)).toBeNull();
    live.unmount();

    render(<OnlineStorefrontCard {...storefrontProps} onlineStoreEnabled={false} />);
    expect(screen.queryByText("storefront-appearance")).toBeNull();
  });

  it("keeps the storefront controls out of the store settings group, which keeps the loyalty switch", () => {
    render(<StoreSettingsGroup {...storeProfileProps} />);
    expect(screen.queryByText("Store URL Slug")).toBeNull();
    expect(screen.queryByText("Enable Online Store")).toBeNull();
    expect(screen.getByRole("switch", { name: "Loyalty program" })).toBeTruthy();
  });

  it("renders nothing at all rather than an empty bordered box", () => {
    const { container } = render(
      <StoreSettingsGroup
        {...storeProfileProps}
        loyalty={undefined}
      />,
    );
    expect(container.textContent).toBe("");
  });

  it("puts the Paystack payout section on the Online store page, not Payment methods", () => {
    render(<OnlineStorePanel {...panelProps} />);
    expect(screen.queryByText("online-payments-section")).not.toBeNull();

    const { container } = render(<PaymentMethodsPanel {...panelProps} />);
    expect(container.textContent).not.toContain("online-payments-section");
  });

  it("only points Payment methods at Online store for someone who can open it", () => {
    const withKey = render(<PaymentMethodsPanel {...panelProps} />);
    expect(screen.getByRole("link", { name: /go to online store/i }).getAttribute("href")).toBe("/settings/online-store");
    withKey.unmount();

    deny("manage_online_store");
    const { container } = render(<PaymentMethodsPanel {...panelProps} />);
    expect(screen.queryByRole("link", { name: /go to online store/i })).toBeNull();
    expect(container.textContent).toContain("payment-accounts-card");
  });
});
