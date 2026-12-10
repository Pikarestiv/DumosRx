import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
});
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/hooks/use-permissions", () => ({
  useHasPermission: () => true,
  useOwnGrantScope: () => ({ unrestricted: true, ownPermissions: [] }),
  useOwnPermissionGroupId: () => null,
}));
vi.mock("@/lib/hooks/use-feature-gate", () => ({
  useFeatureGate: () => ({ canCreateCustomPermissionGroups: true, withRestriction: (fn: () => void) => fn }),
}));
vi.mock("@/lib/hooks/use-permission-groups", () => ({
  usePermissionGroups: () => ({
    groups: [
      { id: "g1", name: "Manager", based_on_role: "manager", is_default: 1, permissions: ["process_sales"] },
      { id: "g2", name: "Night shift", based_on_role: "sales_staff", is_default: 0, permissions: [] },
    ],
    setPermissions: vi.fn(),
    createGroup: vi.fn(),
    copyGroup: vi.fn(),
    revertToDefault: vi.fn(),
    deleteGroup: vi.fn(),
  }),
}));

import { RolesPanel } from "@/components/settings/roles-permissions/roles-panel";

describe("RolesPanel role picker", () => {
  it("offers a labelled Role dropdown showing the selected role, alongside the desktop list", () => {
    render(<RolesPanel />);

    const picker = screen.getByRole("combobox", { name: "Role" });
    expect(picker.textContent).toContain("Manager · Built-in");
    expect(screen.getByRole("navigation", { name: "Roles" })).toBeTruthy();
  });
});
