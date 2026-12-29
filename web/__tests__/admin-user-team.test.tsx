import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { asViewer, nav, preparePointer, renderUsers, request, resetUsers, storeStatus, teamRow, usersState, wireUsers } from "./helpers/admin-users";
import type { AdminUserDetail } from "@/lib/types/admin";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("next/navigation", async () => (await import("./helpers/nav-mock")).navigationMock());

const me = teamRow({ id: "viewer-1", name: "Josh Odumodu", email: "josh@example.com", role_slug: "super_admin", role: "Super Admin", is_self: true, looks_after: 6 });
const sadiq = teamRow({ id: "u-sadiq", name: "Sadiq Bello", email: "sadiq@example.com", role_slug: "agent", role: "Agent", looks_after: 0, last_login_at: null });

const openTeamPanel = async (detail: AdminUserDetail) => {
  usersState.detail = detail;
  nav.url = `tab=team&user=${detail.id}`;
  renderUsers();
  const panel = within(await screen.findByRole("dialog"));
  await panel.findByRole("heading", { name: detail.name });
  return panel;
};

describe("Your team", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-24T12:00:00Z"));
    preparePointer();
    resetUsers();
    vi.mocked(toast.error).mockClear();
    usersState.team = [me, teamRow(), sadiq];
  });

  afterEach(() => vi.useRealTimers());

  it("lists the team with role chips, summaries from the live matrix, stores looked after and no menu on your own row", async () => {
    nav.url = "tab=team";
    renderUsers();

    const table = within(await screen.findByRole("table"));
    const rowOf = (name: RegExp) => within(table.getByRole("link", { name }).closest("tr") as HTMLElement);
    await waitFor(() => expect(rowOf(/Chuka Anene/).getByText("Registers stores, gives trials")).toBeInTheDocument());

    const mine = rowOf(/Josh Odumodu/);
    expect(mine.getByText("(you)")).toBeInTheDocument();
    expect(mine.getByText("Super admin")).toBeInTheDocument();
    expect(mine.getByText("Everything")).toBeInTheDocument();
    expect(mine.getByText("6 stores")).toBeInTheDocument();
    expect(mine.queryByRole("button", { name: /actions for/i })).not.toBeInTheDocument();

    expect(rowOf(/Chuka Anene/).getByText("Platform admin")).toBeInTheDocument();
    expect(rowOf(/Sadiq Bello/).getByText("Registers stores, messages owners")).toBeInTheDocument();
    expect(rowOf(/Sadiq Bello/).getByText("None")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add to team" })).toBeInTheDocument();
    expect(new URLSearchParams(String(request.mock.calls.find((call) => String(call[0]).startsWith("admin/users?"))?.[0]).split("?")[1]).get("account_type")).toBe("platform");
  });

  it("shows the team as cards on a phone", async () => {
    nav.url = "tab=team";
    renderUsers();

    const cards = within(await screen.findByRole("list", { name: "Your team" }));
    const chuka = within(cards.getByRole("link", { name: "Chuka Anene" }).closest("li") as HTMLElement);
    expect(chuka.getByText("Signed in 2 months ago, looks after 2 stores")).toBeInTheDocument();
    expect(within(cards.getByRole("link", { name: /Sadiq Bello/ }).closest("li") as HTMLElement).getByText("Never signed in")).toBeInTheDocument();
  });

  it("shows a member's role choices with long descriptions, the stores they look after and contact details", async () => {
    const panel = await openTeamPanel({
      ...teamRow(),
      looks_after_stores: [{ id: "st-9", name: "Bassey Provisions", location: null, status: storeStatus("offline", "Offline") }],
    });

    expect(panel.getByText("Platform admin, added 18/09/2026")).toBeInTheDocument();
    expect(await panel.findByText("Partner or co-founder. Registers stores, gives trials and sees every store and owner.")).toBeInTheDocument();
    expect(panel.getByText("Can do everything, including deleting stores and changing roles.")).toBeInTheDocument();
    expect(panel.getByRole("radio", { name: /Platform admin/ })).toBeChecked();
    const looksAfter = within(panel.getByRole("region", { name: "Looks after" }));
    expect(looksAfter.getByText("Bassey Provisions")).toBeInTheDocument();
    expect(looksAfter.getByText("Offline")).toBeInTheDocument();
    expect(within(panel.getByRole("region", { name: "Contact details" })).getByText("20/10/2026 10:00")).toBeInTheDocument();
    expect(panel.getByRole("button", { name: "Save role" })).toBeDisabled();
  });

  it("saves only the role, once it has changed", async () => {
    const panel = await openTeamPanel(teamRow());

    await userEvent.click(panel.getByRole("radio", { name: /Agent/ }));
    await userEvent.click(panel.getByRole("button", { name: "Save role" }));

    await waitFor(() => expect(request).toHaveBeenCalledWith("admin/users/u-chuka", { method: "PUT", body: { role: "agent" } }));
  });

  it("offers a custom role as a choice described from its permissions", async () => {
    wireUsersWithRoles();
    const panel = await openTeamPanel(teamRow());

    await userEvent.click(await panel.findByRole("radio", { name: /Support Lead/ }));
    expect(panel.getByText("Sends password links.")).toBeInTheDocument();
    await userEvent.click(panel.getByRole("button", { name: "Save role" }));
    await waitFor(() => expect(request).toHaveBeenCalledWith("admin/users/u-chuka", { method: "PUT", body: { role: "support_lead" } }));
  });

  it("will not let you change your own role or remove yourself", async () => {
    const panel = await openTeamPanel(me);

    expect(panel.getByText("You can't change your own role.")).toBeInTheDocument();
    for (const radio of panel.getAllByRole("radio")) expect(radio).toBeDisabled();
    expect(panel.queryByRole("button", { name: "Save role" })).not.toBeInTheDocument();
    expect(panel.queryByRole("button", { name: "Remove from team" })).not.toBeInTheDocument();
    expect(panel.queryByRole("button", { name: "Manage permissions" })).not.toBeInTheDocument();
  });

  it("offers Manage permissions for an agent or custom role, but not for a super admin", async () => {
    const panel = await openTeamPanel(sadiq);
    await userEvent.click(panel.getByRole("button", { name: "Manage permissions" }));
    expect(await panel.findByRole("button", { name: /cancel/i })).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Sadiq Bello's permissions" })).toBeInTheDocument();
  });

  it("hides Manage permissions on another super admin", async () => {
    const panel = await openTeamPanel(teamRow({ id: "u-ada", name: "Ada Boss", role_slug: "super_admin", role: "Super Admin" }));

    expect(panel.queryByRole("button", { name: "Manage permissions" })).not.toBeInTheDocument();
    expect(panel.getByRole("button", { name: "Remove from team" })).toBeInTheDocument();
  });

  it("removes a member with a confirm and shows the server's refusal for the last super admin", async () => {
    const panel = await openTeamPanel(teamRow({ id: "u-ada", name: "Ada Boss", role_slug: "super_admin", role: "Super Admin" }));
    const refusal = { response: { status: 422 }, message: "There must always be at least one super admin." };
    request.mockImplementation(((url: string, options?: { method?: string }) =>
      url === "admin/users/u-ada/deactivate" && options?.method === "POST" ? Promise.reject(refusal) : Promise.resolve({ data: teamRow({ id: "u-ada", name: "Ada Boss" }) })) as never);

    await userEvent.click(panel.getByRole("button", { name: "Remove from team" }));
    const confirm = within(await screen.findByRole("dialog", { name: "Remove Ada Boss from your team?" }));
    expect(confirm.getByText("Ada Boss can't open the admin until you add them back. Their stores keep their account manager.")).toBeInTheDocument();
    await userEvent.click(confirm.getByRole("button", { name: "Remove from team" }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("There must always be at least one super admin."));
  });

  it("keeps a removed member listed with Removed and Add back", async () => {
    usersState.team = [teamRow({ status: "Inactive" })];
    nav.url = "tab=team";
    renderUsers();

    const row = within((await within(await screen.findByRole("table")).findByRole("link", { name: "Chuka Anene" })).closest("tr") as HTMLElement);
    expect(row.getByText("Removed")).toBeInTheDocument();
    await userEvent.click(row.getByRole("button", { name: "Actions for Chuka Anene" }));
    expect(await screen.findByRole("menuitem", { name: "Add back" })).toBeInTheDocument();
  });

  it("is a super admin's tab only", async () => {
    asViewer("platform_admin", ["view_platform_data", "manage_account_status"]);
    renderUsers();

    await screen.findByRole("table");
    expect(screen.queryByRole("tab", { name: /your team/i })).not.toBeInTheDocument();
  });
});

function wireUsersWithRoles() {
  const roles = [{ id: 9, name: "Support Lead", slug: "support_lead", is_system: false, permissions: ["reset_user_passwords"], user_count: 0 }];
  wireUsers();
  const base = request.getMockImplementation();
  request.mockImplementation(((url: string, options?: { method?: string }) =>
    url.startsWith("admin/roles") ? Promise.resolve({ roles }) : base?.(url, options as never)) as never);
}
