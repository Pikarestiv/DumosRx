import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import {
  DID_YOU_KNOW_TIPS,
  selectVisibleDidYouKnowTips,
  type FeatureGateSnapshot,
} from "@/lib/constants/did-you-know-tips";

const pushMock = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock }),
}));

let mockAuth: {
  user: { id: string; role: string } | null;
  permissionGroup: { permissions: string[]; userId?: string } | null;
} = {
  user: { id: "u-owner", role: "store_owner" },
  permissionGroup: null,
};

vi.mock("@/lib/context/auth-context", () => ({
  useAuth: () => mockAuth,
}));

let mockTier = "starter";
vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({
    storeType: "pharmacy",
    storeProfile: { id: "s1", store_type: "pharmacy", subscription_tier: mockTier },
  }),
}));

vi.mock("@/lib/store/system-config-store", () => ({
  useSystemConfigStore: () => ({ subscriptionPlans: null }),
}));

import { DidYouKnowCard } from "@/components/dashboard/did-you-know-card";

const starterGates: FeatureGateSnapshot = {
  canUseProformaQuotes: false,
  canUseAuditMode: true,
  canUseAdvancedReports: false,
  canUseProcurement: true,
  canUseExpenses: true,
  canUseResellerCommission: false,
  canUseAiAssistant: false,
  canAccessLoyaltyProgramPlan: false,
  canUseEcommerce: false,
  canCreateCustomPermissionGroups: false,
  canManageMultiStore: false,
};

const proGates: FeatureGateSnapshot = {
  canUseProformaQuotes: true,
  canUseAuditMode: true,
  canUseAdvancedReports: true,
  canUseProcurement: true,
  canUseExpenses: true,
  canUseResellerCommission: true,
  canUseAiAssistant: true,
  canAccessLoyaltyProgramPlan: true,
  canUseEcommerce: true,
  canCreateCustomPermissionGroups: true,
  canManageMultiStore: true,
};

const CASHIER = {
  user: { id: "u-cashier", role: "sales_staff" },
  permissionGroup: { userId: "u-cashier", permissions: ["process_sales"] },
};

function setDay(isoLocal: string) {
  vi.setSystemTime(new Date(isoLocal));
}

function shownTitle(): string {
  return screen.getByRole("heading", { level: 2 }).textContent ?? "";
}

function titlesThroughWholeSet(): string[] {
  const seen: string[] = [];
  for (let i = 0; i < DID_YOU_KNOW_TIPS.length + 1; i += 1) {
    seen.push(shownTitle());
    const next = screen.queryByRole("button", { name: "Next tip" });
    if (!next) break;
    fireEvent.click(next);
  }
  return seen;
}

describe("Did you know tip selection", () => {
  it("never exposes tips for features a cashier lacks permission to access", () => {
    const ids = selectVisibleDidYouKnowTips({ user: CASHIER.user, permissionGroup: null, storeType: "pharmacy", gates: proGates }).map((t) => t.id);
    expect(ids).toContain("hold-resume-sales");
    expect(ids).toContain("pos-proforma-quotes");
    expect(ids).not.toContain("blind-cycle-count");
    expect(ids).not.toContain("batch-cost-expiry-edit");
    expect(ids).not.toContain("custom-permission-groups");
    expect(ids).not.toContain("online-storefront");
  });

  it("requires ALL permissions for multi-key tips like batch cost editing", () => {
    const tipIds = (permissions: string[]) =>
      selectVisibleDidYouKnowTips({
        user: { id: "u-staff", role: "specialist" },
        permissionGroup: { userId: "u-staff", permissions },
        storeType: "pharmacy",
        gates: proGates,
      }).map((t) => t.id);
    expect(tipIds(["edit_batch_details"])).not.toContain("batch-cost-expiry-edit");
    expect(tipIds(["edit_batch_details", "view_cost_fields"])).toContain("batch-cost-expiry-edit");
  });

  it("labels plan-gated features on Starter and unlocks them on Pro", () => {
    const owner = { user: { id: "u-owner", role: "store_owner" }, permissionGroup: null, storeType: "pharmacy" };
    const onStarter = selectVisibleDidYouKnowTips({ ...owner, gates: starterGates }).find((t) => t.id === "pos-proforma-quotes");
    expect(onStarter?.planBadge).toBe("Available only on Pro & Enterprise");
    const onPro = selectVisibleDidYouKnowTips({ ...owner, gates: proGates }).find((t) => t.id === "pos-proforma-quotes");
    expect(onPro?.isPlanLocked).toBe(false);
  });

  it("keeps every tip short enough to read at a glance", () => {
    const tooLong = DID_YOU_KNOW_TIPS.filter((tip) => tip.description.length > 120).map(
      (tip) => `${tip.id} (${tip.description.length})`,
    );
    expect(tooLong).toEqual([]);
  });

  it("names the close of day 'Daily close' in every tip", () => {
    const stale = DID_YOU_KNOW_TIPS.filter((tip) =>
      /End of Day|Daily Close/.test(`${tip.title} ${tip.description} ${tip.actionLabel ?? ""}`),
    ).map((tip) => tip.id);
    expect(stale).toEqual([]);
  });
});

describe("DidYouKnowCard daily tip", () => {
  beforeEach(() => {
    cleanup();
    localStorage.clear();
    pushMock.mockClear();
    mockTier = "starter";
    mockAuth = { user: { id: "u-owner", role: "store_owner" }, permissionGroup: null };
    vi.useFakeTimers({ toFake: ["Date"] });
    setDay("2026-12-29T09:00:00");
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows the same tip all day, including after a reload, and a different one the next day", () => {
    render(<DidYouKnowCard />);
    const morning = shownTitle();
    cleanup();

    setDay("2026-12-29T23:59:00");
    render(<DidYouKnowCard />);
    expect(shownTitle()).toBe(morning);
    cleanup();

    setDay("2026-12-30T00:01:00");
    render(<DidYouKnowCard />);
    expect(shownTitle()).not.toBe(morning);
  });

  it("keeps the tip picked with Next tip for the rest of the day", () => {
    render(<DidYouKnowCard />);
    const first = shownTitle();
    fireEvent.click(screen.getByRole("button", { name: "Next tip" }));
    const second = shownTitle();
    expect(second).not.toBe(first);
    cleanup();

    render(<DidYouKnowCard />);
    expect(shownTitle()).toBe(second);
  });

  it("gives two people on the same device their own tip state", () => {
    render(<DidYouKnowCard />);
    fireEvent.click(screen.getByRole("button", { name: "Hide tips until tomorrow" }));
    cleanup();

    mockAuth = CASHIER;
    render(<DidYouKnowCard />);
    expect(screen.getByText(/Did you know\?/i)).toBeTruthy();
  });

  it("hides tips until the next local day after the cross is pressed", () => {
    render(<DidYouKnowCard />);
    fireEvent.click(screen.getByRole("button", { name: "Hide tips until tomorrow" }));
    expect(screen.queryByText(/Did you know\?/i)).toBeNull();
    cleanup();

    setDay("2026-12-29T22:00:00");
    render(<DidYouKnowCard />);
    expect(screen.queryByText(/Did you know\?/i)).toBeNull();
    cleanup();

    setDay("2026-12-30T07:00:00");
    render(<DidYouKnowCard />);
    expect(screen.getByText(/Did you know\?/i)).toBeTruthy();
  });

  it("skips plan-locked tips for someone who cannot upgrade, and never shows a tip outside their permissions", () => {
    mockAuth = CASHIER;
    render(<DidYouKnowCard />);
    const seen = titlesThroughWholeSet();
    const lockedForStarter = DID_YOU_KNOW_TIPS.filter((tip) => tip.gate && !starterGates[tip.gate.key]).map((t) => t.title);
    const visible = selectVisibleDidYouKnowTips({ ...CASHIER, storeType: "pharmacy", gates: starterGates }).map((t) => t.title);

    expect(seen.some((title) => lockedForStarter.includes(title))).toBe(false);
    expect(seen.every((title) => visible.includes(title))).toBe(true);
    expect(screen.queryByText(/Available only on/)).toBeNull();
  });

  it("shows a plan-locked tip with an upgrade link to someone with billing access", () => {
    render(<DidYouKnowCard />);
    for (let i = 0; i < DID_YOU_KNOW_TIPS.length && !screen.queryByText(/Available only on/); i += 1) {
      fireEvent.click(screen.getByRole("button", { name: "Next tip" }));
    }
    fireEvent.click(screen.getByRole("button", { name: "View upgrade plans" }));
    expect(pushMock).toHaveBeenCalledWith("/settings/billing");
  });
});
