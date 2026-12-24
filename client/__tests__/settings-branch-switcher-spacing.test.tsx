import { describe, it, expect, vi } from "vitest";
import React from "react";
import { render, screen } from "@testing-library/react";
import { Tabs } from "@/components/ui/tabs";
import { TooltipProvider } from "@/components/ui/tooltip";

vi.mock("@tanstack/react-query", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-query")>()),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));
vi.mock("@/lib/hooks/use-feature-gate", () => ({ useFeatureGate: () => ({ canManageMultiStore: true, getUpgradeMessage: () => "" }) }));
vi.mock("@/components/settings/store/fleet-form-dialog", () => ({ FleetFormDialog: () => null }));
vi.mock("@/lib/context/auth-context", () => ({ useAuth: () => ({ isAdmin: true }) }));
vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({
    storeProfile: { id: "s1", name: "Cutis Aesthetics & Med Spa" },
    availableStores: [{ id: "s1", name: "Cutis Aesthetics & Med Spa" }, { id: "s2", name: "Back" }],
    activeStoreId: "s1",
    switchStore: vi.fn(),
  }),
}));

import { SettingsBranchSwitcher } from "@/components/settings/settings-branch-switcher";
import { SettingsTabNav } from "@/app/(dashboard)/settings/[tab]/settings-tab-nav";

describe("Settings branch picker spacing", () => {
  it("cancels the header switcher's coarse-pointer negative margin so the picker can't overlap its neighbours on an iPad", () => {
    render(<TooltipProvider><SettingsBranchSwitcher /></TooltipProvider>);
    const trigger = screen.getAllByText("Cutis Aesthetics & Med Spa")[0].closest("button")!;
    expect(trigger.className).not.toMatch(/pointer-coarse:-my-/);
    expect(trigger.className).toMatch(/pointer-coarse:my-0/);
  });

  it("separates the picker from the This branch heading and from Business info", () => {
    render(
      <Tabs value="business-info">
        <SettingsTabNav isAdmin canAccessTab={() => true} branchSwitcher={<span data-testid="picker" />} />
      </Tabs>,
    );
    const wrapper = screen.getByTestId("picker").parentElement!;
    expect(wrapper.className).toMatch(/\bmt-1\b/);
    expect(wrapper.className).toMatch(/\bmb-2\b/);
  });
});
