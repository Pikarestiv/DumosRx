import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import {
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
    storeProfile: {
      id: "s1",
      store_type: "pharmacy",
      subscription_tier: mockTier,
    },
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
  canAccessLoyaltyProgramPlan: true,
  canUseEcommerce: true,
  canCreateCustomPermissionGroups: true,
  canManageMultiStore: true,
};

describe("DidYouKnowCard & role/plan tip filtering", () => {
  beforeEach(() => {
    cleanup();
    sessionStorage.clear();
    pushMock.mockClear();
    mockTier = "starter";
    mockAuth = {
      user: { id: "u-owner", role: "store_owner" },
      permissionGroup: null,
    };
  });

  it("never exposes tips for features a cashier lacks permission to access", () => {
    const cashierTips = selectVisibleDidYouKnowTips({
      user: { id: "u-cashier", role: "sales_staff" },
      permissionGroup: null,
      storeType: "pharmacy",
      gates: proGates,
    });

    const ids = cashierTips.map((t) => t.id);
    expect(ids).toContain("hold-resume-sales");
    expect(ids).toContain("pos-proforma-quotes");
    expect(ids).toContain("customer-requested-products");

    expect(ids).not.toContain("blind-cycle-count");
    expect(ids).not.toContain("batch-cost-expiry-edit");
    expect(ids).not.toContain("po-supplier-price-history");
    expect(ids).not.toContain("custom-permission-groups");
    expect(ids).not.toContain("online-storefront");
  });

  it("requires ALL permissions for multi-key tips like batch cost editing", () => {
    const withoutCostView = selectVisibleDidYouKnowTips({
      user: { id: "u-staff", role: "specialist" },
      permissionGroup: {
        userId: "u-staff",
        permissions: ["edit_batch_details"],
      },
      storeType: "pharmacy",
      gates: proGates,
    });
    expect(withoutCostView.map((t) => t.id)).not.toContain("batch-cost-expiry-edit");

    const withBoth = selectVisibleDidYouKnowTips({
      user: { id: "u-staff", role: "specialist" },
      permissionGroup: {
        userId: "u-staff",
        permissions: ["edit_batch_details", "view_cost_fields"],
      },
      storeType: "pharmacy",
      gates: proGates,
    });
    expect(withBoth.map((t) => t.id)).toContain("batch-cost-expiry-edit");
  });

  it("labels plan-gated features with 'Available only on ...' on Starter and unlocks them on Pro", () => {
    const onStarter = selectVisibleDidYouKnowTips({
      user: { id: "u-owner", role: "store_owner" },
      permissionGroup: null,
      storeType: "pharmacy",
      gates: starterGates,
    });
    const quoteTipStarter = onStarter.find((t) => t.id === "pos-proforma-quotes");
    expect(quoteTipStarter?.isPlanLocked).toBe(true);
    expect(quoteTipStarter?.planBadge).toBe("Available only on Pro & Enterprise");

    const onPro = selectVisibleDidYouKnowTips({
      user: { id: "u-owner", role: "store_owner" },
      permissionGroup: null,
      storeType: "pharmacy",
      gates: proGates,
    });
    const quoteTipPro = onPro.find((t) => t.id === "pos-proforma-quotes");
    expect(quoteTipPro?.isPlanLocked).toBe(false);
    expect(quoteTipPro?.planBadge).toBeNull();
  });

  it("cycles through tips, shows View upgrade plans only to billing managers, and dismisses cleanly", () => {
    mockTier = "starter";
    mockAuth = {
      user: { id: "u-cashier", role: "sales_staff" },
      permissionGroup: {
        userId: "u-cashier",
        permissions: ["process_sales"],
      },
    };

    render(<DidYouKnowCard />);
    expect(screen.getByText(/Did you know\?/i)).toBeTruthy();

    // Cashier has 3 tips with process_sales? Wait: hold_sales is withheld, so 2 tips:
    // pos-proforma-quotes (locked on Starter) and customer-requested-products (unlocked).
    if (!screen.queryByText("Available only on Pro & Enterprise")) {
      fireEvent.click(screen.getByRole("button", { name: "Next feature tip" }));
    }
    expect(screen.getByText("Available only on Pro & Enterprise")).toBeTruthy();
    // Cashier lacks manage_billing -> no View upgrade plans button!
    expect(screen.queryByRole("button", { name: /View upgrade plans/i })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Dismiss feature tips for this session" }));
    expect(screen.queryByText(/Did you know\?/i)).toBeNull();
  });
});
