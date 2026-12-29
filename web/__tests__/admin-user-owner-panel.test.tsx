import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { asViewer, nav, ownerRow, preparePointer, renderUsers, request, resetUsers, storeStatus, usersState } from "./helpers/admin-users";
import type { AdminUserDetail } from "@/lib/types/admin";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("next/navigation", async () => (await import("./helpers/nav-mock")).navigationMock());

const zobia = (over: Partial<AdminUserDetail> = {}): AdminUserDetail => ({
  ...ownerRow(),
  stores: [
    {
      id: "st-1",
      name: "Zobia Pharmacy",
      location: "Owerri",
      status: storeStatus("sync_failing", "Sync failing"),
      plan_name: "pro",
      plan_ends_at: "2027-01-17T10:00:00+00:00",
      plan_is_trial: false,
      staff_count: 2,
    },
  ],
  sign_in: { last_login_at: "2026-12-09T14:30:00+00:00", devices: 2 },
  ...over,
});

const openPanel = async (detail = zobia()) => {
  usersState.detail = detail;
  nav.url = `user=${detail.id}`;
  renderUsers();
  const panel = within(await screen.findByRole("dialog"));
  await panel.findByRole("heading", { name: detail.name });
  return panel;
};

const card = (panel: ReturnType<typeof within>, name: string) => within(panel.getByRole("region", { name }));

describe("Owner panel", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-24T12:00:00Z"));
    preparePointer();
    resetUsers();
  });

  afterEach(() => vi.useRealTimers());

  it("shows contact details, a role that can't be changed, the store with status, plan and staff, and sign-in", async () => {
    const panel = await openPanel();

    expect(panel.getByText("Store owner, joined 03/10/2026")).toBeInTheDocument();
    const contact = card(panel, "Contact details");
    expect(contact.getByText("0800 000 0011")).toBeInTheDocument();
    expect(contact.getByText("zobia@example.com")).toBeInTheDocument();
    expect(contact.getByText("Store owner")).toBeInTheDocument();
    expect(contact.getByText("Can't be changed")).toBeInTheDocument();

    const store = card(panel, "Store");
    expect(store.getByRole("link", { name: /Zobia Pharmacy/ })).toHaveAttribute("href", "/admin/stores/details?id=st-1");
    expect(store.getByText("Sync failing")).toBeInTheDocument();
    expect(store.getByText("Owerri. Pro, paid to 17/01/2027. 2 staff.")).toBeInTheDocument();

    const signIn = card(panel, "Signing in");
    expect(signIn.getByText("09/12/2026 14:30")).toBeInTheDocument();
    expect(signIn.getByText("2 devices")).toBeInTheDocument();
    expect(signIn.queryByText(/sign out/i)).not.toBeInTheDocument();
  });

  it("says when a trial ends instead of a paid-to date", async () => {
    const [first] = zobia().stores ?? [];
    const detail = zobia({ stores: [{ ...first, plan_name: "starter", plan_is_trial: true, plan_ends_at: "2026-12-30T00:00:00+00:00", staff_count: 0 }] });
    const panel = await openPanel(detail);

    expect(card(panel, "Store").getByText("Owerri. Starter trial, ends 30/12/2026. 0 staff.")).toBeInTheDocument();
  });

  it("gives a super admin every action", async () => {
    const panel = await openPanel();

    expect(panel.getByRole("link", { name: "WhatsApp" })).toHaveAttribute("href", "https://wa.me/2348000000011");
    expect(panel.getByRole("button", { name: "Send app message" })).toBeInTheDocument();
    expect(card(panel, "Contact details").getByRole("button", { name: "Edit" })).toBeInTheDocument();
    expect(panel.getByRole("button", { name: "Get a sign-in link" })).toBeInTheDocument();
    expect(panel.getByRole("button", { name: "Reset password" })).toBeInTheDocument();
    expect(panel.getByRole("button", { name: "Turn off sign-in" })).toBeInTheDocument();
  });

  it("gives a platform admin with the grants everything but editing contact details", async () => {
    asViewer("platform_admin", ["view_platform_data", "send_notifications", "impersonate_store", "reset_user_passwords", "manage_account_status"]);
    const panel = await openPanel();

    expect(card(panel, "Contact details").queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
    expect(panel.getByRole("button", { name: "Get a sign-in link" })).toBeInTheDocument();
    expect(panel.getByRole("button", { name: "Reset password" })).toBeInTheDocument();
    expect(panel.getByRole("button", { name: "Turn off sign-in" })).toBeInTheDocument();
  });

  it("gives an agent only messaging", async () => {
    asViewer("agent", ["view_platform_data", "send_notifications", "create_accounts"]);
    const panel = await openPanel();

    expect(panel.getByRole("button", { name: "Send app message" })).toBeInTheDocument();
    for (const name of ["Edit", "Get a sign-in link", "Reset password", "Turn off sign-in"]) {
      expect(panel.queryByRole("button", { name })).not.toBeInTheDocument();
    }
  });

  it("hides WhatsApp when there is no number", async () => {
    const panel = await openPanel(zobia({ owner_whatsapp: null }));

    expect(panel.queryByRole("link", { name: "WhatsApp" })).not.toBeInTheDocument();
  });

  it("edits contact details inline and sends only what changed", async () => {
    const panel = await openPanel();

    await userEvent.click(card(panel, "Contact details").getByRole("button", { name: "Edit" }));
    const form = within(panel.getByRole("region", { name: "Edit contact details" }));
    expect(form.getByText("They sign in with this.")).toBeInTheDocument();
    await userEvent.clear(form.getByLabelText("Phone"));
    await userEvent.type(form.getByLabelText("Phone"), "0800 111 2222");
    await userEvent.click(form.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(request).toHaveBeenCalledWith("admin/users/u-zobia", { method: "PUT", body: { phone: "0800 111 2222" } }));
  });

  it("refuses an invalid email before sending anything", async () => {
    const panel = await openPanel();

    await userEvent.click(card(panel, "Contact details").getByRole("button", { name: "Edit" }));
    const form = within(panel.getByRole("region", { name: "Edit contact details" }));
    await userEvent.clear(form.getByLabelText("Email"));
    await userEvent.type(form.getByLabelText("Email"), "not-an-email");
    await userEvent.click(form.getByRole("button", { name: "Save changes" }));

    expect(form.getByText("Enter a valid email address.")).toBeInTheDocument();
    expect(request.mock.calls.some((call) => (call[1] as { method?: string } | undefined)?.method === "PUT")).toBe(false);
  });

  it("confirms Turn off sign-in with what really happens to the owner's tills", async () => {
    const panel = await openPanel();

    await userEvent.click(panel.getByRole("button", { name: "Turn off sign-in" }));

    const confirm = within(await screen.findByRole("dialog", { name: "Turn off Ifeanyi's sign-in?" }));
    expect(confirm.getByText("Stops Ifeanyi signing in. Tills set up with Ifeanyi's account stop syncing and lock until you turn it back on. Staff on their own sign-in keep working.")).toBeInTheDocument();
    await userEvent.click(confirm.getByRole("button", { name: "Turn off sign-in" }));
    await waitFor(() => expect(request).toHaveBeenCalledWith("admin/users/u-zobia/deactivate", { method: "POST" }));
  });

  it("offers to turn sign-in back on when it is off", async () => {
    const panel = await openPanel(zobia({ status: "Inactive" }));

    expect(panel.getByText("Sign-in off")).toBeInTheDocument();
    expect(panel.getByText("Ifeanyi can't sign in now.")).toBeInTheDocument();
    expect(panel.getByRole("button", { name: "Turn sign-in back on" })).toBeInTheDocument();
  });

  it("still shows what it can for an older server's row without store details or sign-in counts", async () => {
    const panel = await openPanel(zobia({ stores: undefined, sign_in: undefined, store: "Zobia Pharmacy", store_id: "st-1", last_login_at: null }));

    expect(card(panel, "Store").getByText("Zobia Pharmacy")).toBeInTheDocument();
    expect(card(panel, "Signing in").getByText("Never")).toBeInTheDocument();
    expect(card(panel, "Signing in").queryByText(/devices?$/)).not.toBeInTheDocument();
  });

  it("shows the store loading for Get a sign-in link, and a retry if it fails, never an empty dialog", async () => {
    const panel = await openPanel();
    const base = request.getMockImplementation();
    request.mockImplementation(((url: string, options?: unknown) =>
      url === "admin/stores/st-1" ? Promise.reject({ response: { status: 500 } }) : base?.(url, options as never)) as never);

    await userEvent.click(panel.getByRole("button", { name: "Get a sign-in link" }));

    const dialog = within(await screen.findByRole("dialog", { name: "Help them sign in" }));
    expect(await dialog.findByText("The store could not be loaded.")).toBeInTheDocument();
    expect(dialog.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });
});
