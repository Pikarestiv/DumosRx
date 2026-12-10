import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { StaffListItem } from "@/lib/types/user";

if (!window.matchMedia) {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

vi.mock("@/lib/context/auth-context", () => ({
  useAuth: () => ({ isAdmin: true }),
  checkIsAdmin: (role?: string) => role === "admin" || role === "store_owner",
}));

vi.mock("sonner", () => ({
  toast: { error: vi.fn(), success: vi.fn() },
}));

import { StaffList } from "@/components/settings/staff/staff-list";
import { staffRowMenu } from "@/components/settings/staff/staff-list-parts";

const handlers = { onEdit: vi.fn(), onDeactivate: vi.fn(), onReactivate: vi.fn(), onDelete: vi.fn() };
const labels = (user: StaffListItem, isMainAccount = false) => staffRowMenu(user, isMainAccount, handlers).map((item) => item.label);

function staff(overrides: Partial<StaffListItem> = {}): StaffListItem {
  return {
    id: "u1",
    first_name: "Ada",
    last_name: "Obi",
    username: "ada",
    role: "sales_staff",
    store_id: "store-a",
    is_active: 1,
    created_at: "2026-01-01T00:00:00.000Z",
    has_pin: 1,
    ...overrides,
  };
}

function renderList(users: StaffListItem[]) {
  render(
    <StaffList
      users={users}
      isLoading={false}
      onEdit={vi.fn()}
      onDelete={vi.fn()}
      onReactivate={vi.fn()}
    />,
  );
}

// U8: "delete staff" is really a reversible deactivation (the confirm dialog says so), but the row used a red trash icon a…
// Rationale: docs/CLIENT_COMMENTS.md#block-__tests__-staff-list-ui-test-tsx-L56
describe("StaffList row affordances", () => {
  it("puts every action for active staff behind one ⋯ menu, in words", () => {
    renderList([staff()]);

    expect(screen.getAllByRole("button", { name: "More actions for Ada Obi" }).length).toBeGreaterThan(0);
    expect(screen.queryAllByLabelText("Delete ada")).toHaveLength(0);
    expect(screen.queryAllByLabelText("Edit Ada Obi")).toHaveLength(0);
    expect(labels(staff())).toEqual(["Edit", "Disable sign-in", "Delete"]);
  });

  it("only claims a PIN is set when the row says so", () => {
    renderList([staff({ has_pin: 1 })]);
    expect(screen.getAllByText("PIN set").length).toBeGreaterThan(0);
    expect(screen.queryAllByText("No PIN")).toHaveLength(0);
  });

  it("says so when an account has no PIN yet", () => {
    renderList([staff({ has_pin: 0 })]);
    expect(screen.getAllByText("No PIN").length).toBeGreaterThan(0);
    expect(screen.queryAllByText("PIN set")).toHaveLength(0);
  });

  it("does not claim a PIN is set when the query didn't report one", () => {
    renderList([staff({ has_pin: undefined })]);
    expect(screen.queryAllByText("PIN set")).toHaveLength(0);
  });

  it("offers reactivation and deletion for an inactive account", () => {
    expect(labels(staff({ is_active: 0 }))).toEqual(["Edit", "Turn sign-in back on", "Delete"]);
  });

  it("shows the staff member's permission group as their role", () => {
    renderList([staff({ permission_group_name: "Cashier+StockManager" })]);
    expect(screen.getAllByText("Cashier+StockManager").length).toBeGreaterThan(0);
    expect(screen.queryAllByText("sales staff")).toHaveLength(0);
  });

  it("falls back to the base role when the member has no group", () => {
    renderList([staff({ permission_group_name: null })]);
    expect(screen.getAllByText("sales staff").length).toBeGreaterThan(0);
  });

  it("never offers Delete on a main account, and no menu at all for the owner or default-admin", () => {
    expect(labels(staff({ role: "admin", store_id: undefined }), true)).toEqual(["Edit", "Disable sign-in"]);
    expect(labels(staff({ id: "default-admin", username: "admin", role: "admin" }))).toEqual([]);

    renderList([staff({ id: "o1", first_name: "Olu", last_name: "Owner", role: "store_owner", store_id: undefined })]);
    expect(screen.queryAllByRole("button", { name: /More actions for Olu Owner/ })).toHaveLength(0);
  });
});
