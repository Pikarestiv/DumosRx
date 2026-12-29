import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { asViewer, listQuery, nav, ownerRow, preparePointer, renderUsers, resetUsers, storeStatus, usersMeta, usersState } from "./helpers/admin-users";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("next/navigation", async () => (await import("./helpers/nav-mock")).navigationMock());

const table = async () => within(await screen.findByRole("table"));
const rowFor = async (name: string) => (await (await table()).findByRole("link", { name })).closest("tr") as HTMLElement;
const openMenu = async (name = "Ifeanyi Zobia") => {
  await userEvent.click((await table()).getByRole("button", { name: `Actions for ${name}` }));
  return within(await screen.findByRole("menu"));
};

describe("Platform users: store owners list", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-24T12:00:00Z"));
    preparePointer();
    resetUsers();
  });

  afterEach(() => vi.useRealTimers());

  it("shows each owner with phone, WhatsApp, the store's status and when they last signed in", async () => {
    usersState.owners = [
      ownerRow(),
      ownerRow({
        id: "u-ezinne",
        name: "Ezinne Nwosu",
        email: "ezinne@example.com",
        owner_whatsapp: null,
        last_login_at: null,
        stores: [{ id: "st-2", name: "Ezinne Chemist", location: "Enugu", status: storeStatus("selling", "Selling") }],
      }),
    ];
    renderUsers();

    const zobia = within(await rowFor("Ifeanyi Zobia"));
    expect(zobia.getByText("zobia@example.com")).toBeInTheDocument();
    expect(zobia.getByText("0800 000 0011")).toBeInTheDocument();
    expect(zobia.getByRole("link", { name: "WhatsApp Ifeanyi Zobia" })).toHaveAttribute("href", "https://wa.me/2348000000011");
    expect(zobia.getByText("Zobia Pharmacy")).toBeInTheDocument();
    expect(zobia.getByText("Sync failing")).toBeInTheDocument();
    expect(zobia.getByText("2 weeks ago")).toBeInTheDocument();
    expect(zobia.getByText("03/10/2026")).toBeInTheDocument();

    const ezinne = within(await rowFor("Ezinne Nwosu"));
    expect(ezinne.getByText("Never")).toBeInTheDocument();
    expect(ezinne.getByText("Staff are using it")).toBeInTheDocument();
    expect(ezinne.queryByRole("link", { name: /WhatsApp/ })).not.toBeInTheDocument();
    expect(screen.getByText("9 owners")).toBeInTheDocument();
  });

  it("asks for 50 owners at a time with tab and quick-filter counts", async () => {
    renderUsers();

    expect(await screen.findByRole("tab", { name: "Store owners, 9" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Your team, 4" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Everyone 9" })).toHaveAttribute("aria-checked", "true");
    expect(listQuery().get("per_page")).toBe("50");
    expect(listQuery().get("account_type")).toBe("owners");
  });

  it("puts the quick filter in the URL and asks the server for it", async () => {
    renderUsers();

    await userEvent.click(await screen.findByRole("radio", { name: "Never signed in 1" }));

    await waitFor(() => expect(listQuery().get("signed_in")).toBe("never"));
    expect(nav.url).toBe("signed_in=never");
  });

  it("opens the person's panel from the row by adding them to the URL, and leaves Ctrl-click to the browser", async () => {
    renderUsers();

    const link = (await table()).getByRole("link", { name: "Ifeanyi Zobia" });
    expect(link).toHaveAttribute("href", "/admin/users/?user=u-zobia");
    expect(fireEvent.click(link, { ctrlKey: true })).toBe(true);
    expect(nav.url).toBe("");

    await userEvent.click(within(await rowFor("Ifeanyi Zobia")).getByText("zobia@example.com"));
    expect(nav.url).toBe("user=u-zobia");
  });

  it("offers a super admin every row action but never Delete or any plan action", async () => {
    renderUsers();
    const menu = await openMenu();

    for (const label of ["Open", "Send app message", "WhatsApp", "Get a sign-in link", "Reset password", "Turn off sign-in"]) {
      expect(menu.getByRole("menuitem", { name: label })).toBeInTheDocument();
    }
    expect(menu.queryByRole("menuitem", { name: /delete/i })).not.toBeInTheDocument();
    expect(menu.queryByRole("menuitem", { name: /trial|plan/i })).not.toBeInTheDocument();
  });

  it("hides what an agent with only page access may not do", async () => {
    asViewer("agent", ["view_platform_data", "send_notifications", "create_accounts"]);
    renderUsers();
    const menu = await openMenu();

    expect(menu.getByRole("menuitem", { name: "Send app message" })).toBeInTheDocument();
    expect(menu.queryByRole("menuitem", { name: "Get a sign-in link" })).not.toBeInTheDocument();
    expect(menu.queryByRole("menuitem", { name: "Reset password" })).not.toBeInTheDocument();
    expect(menu.queryByRole("menuitem", { name: "Turn off sign-in" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: /your team/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Export" })).not.toBeInTheDocument();
  });

  it("lets a platform admin with the grants act on an owner, but not turn off a super admin", async () => {
    asViewer("platform_admin", ["view_platform_data", "impersonate_store", "reset_user_passwords", "manage_account_status"]);
    usersState.owners = [ownerRow(), ownerRow({ id: "u-boss", name: "Big Boss", role_slug: "super_admin", stores: [] })];
    renderUsers();

    const menu = await openMenu();
    expect(menu.getByRole("menuitem", { name: "Get a sign-in link" })).toBeInTheDocument();
    expect(menu.getByRole("menuitem", { name: "Reset password" })).toBeInTheDocument();
    expect(menu.getByRole("menuitem", { name: "Turn off sign-in" })).toBeInTheDocument();
    expect(menu.queryByRole("menuitem", { name: "Send app message" })).not.toBeInTheDocument();
    await userEvent.keyboard("{Escape}");

    const boss = await openMenu("Big Boss");
    expect(boss.queryByRole("menuitem", { name: "Turn off sign-in" })).not.toBeInTheDocument();
  });

  it("turns off an owner's sign-in only after saying what happens to their tills", async () => {
    const { webApiClient } = await import("@/lib/api/client");
    renderUsers();
    const menu = await openMenu();
    await userEvent.click(menu.getByRole("menuitem", { name: "Turn off sign-in" }));

    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByText(/Tills set up with Ifeanyi's account stop syncing and lock until you turn it back on\. Staff on their own sign-in keep working\./)).toBeInTheDocument();
    expect(dialog.queryByText(/staff can still sell/i)).not.toBeInTheDocument();
    await userEvent.click(dialog.getByRole("button", { name: "Turn off sign-in" }));

    await waitFor(() => expect(webApiClient.request).toHaveBeenCalledWith("admin/users/u-zobia/deactivate", { method: "POST" }));
  });

  it("offers to turn sign-in back on for an owner whose sign-in is off", async () => {
    usersState.owners = [ownerRow({ status: "Inactive" })];
    renderUsers();

    expect(within(await rowFor("Ifeanyi Zobia")).getByText("Sign-in off")).toBeInTheDocument();
    const menu = await openMenu();
    expect(menu.getByRole("menuitem", { name: "Turn sign-in back on" })).toBeInTheDocument();
  });

  it("gates Message all owners on send_notifications and Export on super admin", async () => {
    asViewer("platform_admin", ["view_platform_data"]);
    const { unmount } = renderUsers();
    await table();
    expect(screen.queryByRole("button", { name: "Message all owners" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Export" })).not.toBeInTheDocument();
    unmount();

    asViewer("agent", ["view_platform_data", "send_notifications"]);
    renderUsers();
    expect(await screen.findByRole("button", { name: "Message all owners" })).toBeInTheDocument();
  });

  it("sends Message all owners to the owners the list shows", async () => {
    const { webApiClient } = await import("@/lib/api/client");
    const post = vi.spyOn(webApiClient, "post").mockResolvedValue({ message: "ok", count: 9 });
    nav.url = "signed_in=stale_30d&search=zob";
    renderUsers();

    await userEvent.click(await screen.findByRole("button", { name: "Message all owners" }));
    const dialog = within(await screen.findByRole("dialog"));
    await userEvent.type(dialog.getByPlaceholderText("Enter your message here..."), "Please sign in");
    await userEvent.click(dialog.getByRole("button", { name: "Send to All" }));
    expect(dialog.getByText(/Sending to: store owners, matching "zob", not signed in for 30 days\./)).toBeInTheDocument();
    expect(dialog.queryByText(/stale_30d/)).not.toBeInTheDocument();
    await userEvent.click(dialog.getByRole("button", { name: "Yes, Send to 9 Users" }));

    await waitFor(() =>
      expect(post).toHaveBeenCalledWith("/admin/users/bulk-notify", expect.objectContaining({ filters: { account_type: "owners", search: "zob", signed_in: "stale_30d" } })),
    );
  });

  it("still lists owners from an older server that sends no store status or counts", async () => {
    usersState.owners = [ownerRow({ stores: undefined, store_count: undefined, owner_whatsapp: undefined })];
    usersState.meta = usersMeta({ counts: undefined, total: 1 });
    renderUsers();

    const row = within(await rowFor("Ifeanyi Zobia"));
    expect(row.getByText("Zobia Pharmacy")).toBeInTheDocument();
    expect(row.queryByText("Sync failing")).not.toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Store owners" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Everyone" })).toBeInTheDocument();
  });

  it("shows owners as cards on a phone, with the store and a sign-in sentence", async () => {
    usersState.owners = [ownerRow(), ownerRow({ id: "u-n", name: "Nkiru Obi", last_login_at: null, stores: [], store: "Nkiru Pharmacy" })];
    renderUsers();

    const cards = within(await screen.findByRole("list", { name: "Store owners" }));
    const zobia = within(cards.getByRole("link", { name: "Ifeanyi Zobia" }).closest("li") as HTMLElement);
    expect(zobia.getByText("Zobia Pharmacy")).toBeInTheDocument();
    expect(zobia.getByText("Signed in 2 weeks ago")).toBeInTheDocument();
    expect(zobia.getByRole("link", { name: "WhatsApp Ifeanyi Zobia" })).toBeInTheDocument();
    expect(within(cards.getByRole("link", { name: "Nkiru Obi" }).closest("li") as HTMLElement).getByText("Never signed in")).toBeInTheDocument();
  });

  it("keeps a non-super admin on the owners tab even with tab=team in the URL", async () => {
    asViewer("platform_admin", ["view_platform_data"]);
    nav.url = "tab=team";
    renderUsers();

    await table();
    expect(listQuery().get("account_type")).toBe("owners");
  });
});
