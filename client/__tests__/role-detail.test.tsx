import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
});

import { RoleDetail, ROLE_CHANGE_NOTE } from "@/components/settings/roles-permissions/role-detail";
import { categorySummary } from "@/components/settings/roles-permissions/role-permission-groups";
import { discardAllUnsavedEdits, hasUnsavedEdits } from "@/lib/hooks/use-unsaved-edit";
import type { PermissionGroupRow } from "@/lib/hooks/use-permission-groups";

const cashier: PermissionGroupRow = {
  id: "g1",
  name: "Cashier",
  based_on_role: "sales_staff",
  is_default: 1,
  permissions: ["process_sales", "apply_discounts"],
};

const owner = { unrestricted: true, ownPermissions: [] };

function renderRole(overrides: Partial<Parameters<typeof RoleDetail>[0]> = {}) {
  const onSave = vi.fn(() => Promise.resolve());
  render(
    <RoleDetail
      group={cashier}
      ownGroupId={null}
      grantScope={owner}
      onSave={onSave}
      onDuplicate={vi.fn()}
      onReset={vi.fn(() => Promise.resolve())}
      onDelete={vi.fn(() => Promise.resolve())}
      {...overrides}
    />,
  );
  return { onSave };
}

describe("one role at a time", () => {
  afterEach(() => discardAllUnsavedEdits());

  it("reads Allowed and Not allowed in view mode, with no switches", () => {
    renderRole();
    expect(screen.getByText("Process sales")).toBeTruthy();
    expect(screen.getAllByText("Allowed").length).toBe(2);
    expect(screen.getAllByText("Not allowed").length).toBeGreaterThan(0);
    expect(screen.queryByRole("switch")).toBeNull();
    expect(screen.getByText(/Built-in · 2 of \d+ permissions allowed/)).toBeTruthy();
  });

  it("Edit permissions turns rows into switches and saves only what changed", async () => {
    const { onSave } = renderRole();
    fireEvent.click(screen.getByRole("button", { name: /edit permissions/i }));
    expect(screen.getByText(ROLE_CHANGE_NOTE)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Save changes" }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(screen.getByRole("switch", { name: "Change price at checkout" }));
    fireEvent.click(screen.getByRole("switch", { name: "Apply discounts" }));
    expect(hasUnsavedEdits()).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0]).toEqual(["g1", ["process_sales", "override_price"]]);
  });

  it("locks keys the editor doesn't hold, and blocks editing a role above them", () => {
    renderRole({ grantScope: { unrestricted: false, ownPermissions: ["process_sales", "apply_discounts", "hold_sales"] } });
    fireEvent.click(screen.getByRole("button", { name: /edit permissions/i }));
    expect((screen.getByRole("switch", { name: "Hold and resume a sale" }) as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByRole("switch", { name: "Change price at checkout" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("does not let someone edit a role holding keys they lack", () => {
    renderRole({ grantScope: { unrestricted: false, ownPermissions: ["process_sales"] } });
    expect((screen.getByRole("button", { name: /edit permissions/i }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("categorySummary", () => {
  it.each([
    [["a"], "1 of 3 allowed"],
    [["a", "b", "c"], "All allowed"],
    [["a", "b", "c", "x"], "All allowed"],
  ])("summarises %j out of a, b, c", (granted, expected) => {
    expect(categorySummary(["a", "b", "c"], new Set(granted))).toBe(expected);
  });

  it("says None allowed when nothing in the group is granted", () => {
    expect(categorySummary(["a", "b"], new Set())).toBe("None allowed");
  });
});
