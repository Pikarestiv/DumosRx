import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

const auth = vi.hoisted(() => ({
  user: { id: "u1", role: "store_owner" } as { id: string; role: string },
  permissionGroup: null as { permissions: string[]; userId?: string } | null,
}));
vi.mock("@/lib/context/auth-context", () => ({ useAuth: () => auth }));
vi.mock("@/lib/hooks/use-feature-gate", () => ({
  useFeatureGate: () => ({ canUseExpenses: false, getUpgradeMessage: () => "Upgrade to use this." }),
}));

import { LockedModuleOverlay } from "@/components/dashboard/locked-module-overlay";

const link = () => screen.getByRole("link");

describe("plan links follow billing access", () => {
  beforeEach(() => {
    auth.user = { id: "u1", role: "store_owner" };
    auth.permissionGroup = null;
  });

  it("sends the owner straight to Billing", () => {
    render(<LockedModuleOverlay featureName="Expenses" featureKey="expenses" />);
    expect(link().textContent).toBe("Upgrade Plan");
    expect(link().getAttribute("href")).toBe("/settings/billing");
  });

  it("sends a role with Manage billing to Billing", () => {
    auth.user = { id: "u2", role: "manager" };
    auth.permissionGroup = { permissions: ["manage_billing"], userId: "u2" };
    render(<LockedModuleOverlay featureName="Expenses" featureKey="expenses" />);
    expect(link().getAttribute("href")).toBe("/settings/billing");
  });

  it("sends an Admin without Manage billing to the account manager, never to a page they would bounce off", () => {
    auth.user = { id: "u3", role: "admin" };
    auth.permissionGroup = { permissions: ["manage_staff", "factory_reset"], userId: "u3" };
    render(<LockedModuleOverlay featureName="Expenses" featureKey="expenses" />);
    expect(link().textContent).toBe("Contact account manager");
    expect(link().getAttribute("href")).toBe("/settings/help-support#contact-specialist");
  });
});
