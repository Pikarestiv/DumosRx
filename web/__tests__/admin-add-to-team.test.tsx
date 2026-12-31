import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import AddToTeamRedirect from "@/app/admin/users/new/page";
import ResetPasswordPage from "@/app/reset-password/page";
import { webApiClient } from "@/lib/api/client";
import { nav, preparePointer, renderUsers, request, resetUsers } from "./helpers/admin-users";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }));
vi.mock("next/navigation", async () => (await import("./helpers/nav-mock")).navigationMock());
vi.mock("next/image", () => ({ default: () => null }));

const createCalls = () => request.mock.calls.filter((call) => call[0] === "admin/users" && (call[1] as { method?: string } | undefined)?.method === "POST");

const fill = async (dialog: ReturnType<typeof within>) => {
  await userEvent.type(dialog.getByLabelText("First name"), "Sadiq");
  await userEvent.type(dialog.getByLabelText("Last name"), "Bello");
  await userEvent.type(dialog.getByLabelText("Email"), "sadiq@example.com");
};

const openDialog = async () => {
  nav.url = "tab=team";
  renderUsers();
  await userEvent.click(await screen.findByRole("button", { name: "Add to team" }));
  return within(await screen.findByRole("dialog", { name: "Add to your team" }));
};

describe("Add to team", () => {
  beforeEach(() => {
    preparePointer();
    resetUsers();
    vi.mocked(toast.success).mockClear();
    vi.mocked(toast.warning).mockClear();
  });

  it("invites an agent by default without sending a password, and keeps the dialog in the URL", async () => {
    const dialog = await openDialog();
    expect(nav.url).toBe("tab=team&add=1");
    expect(dialog.getByText("They get an email with a link to set their own password.")).toBeInTheDocument();
    expect(dialog.getByRole("radio", { name: /Agent/ })).toBeChecked();
    expect(dialog.queryByLabelText(/password/i)).not.toBeInTheDocument();

    await fill(dialog);
    await userEvent.click(dialog.getByRole("button", { name: "Send invite" }));

    await waitFor(() => expect(createCalls()).toHaveLength(1));
    expect(createCalls()[0][1]).toEqual({ method: "POST", body: { first_name: "Sadiq", last_name: "Bello", email: "sadiq@example.com", role: "agent" } });
    expect(toast.success).toHaveBeenCalledWith("Invite sent to sadiq@example.com");
    await waitFor(() => expect(nav.url).toBe("tab=team"));
  });

  it("says when the account was made but the email did not send", async () => {
    request.mockImplementation(((url: string, options?: { method?: string }) =>
      url === "admin/users" && options?.method === "POST" ? Promise.resolve({ invited: false }) : Promise.resolve({ data: [], meta: undefined, roles: [] })) as never);
    const dialog = await openDialog();

    await fill(dialog);
    await userEvent.click(dialog.getByRole("button", { name: "Send invite" }));

    await waitFor(() => expect(toast.warning).toHaveBeenCalledWith("Account made, but the email didn't send. Use Reset password to send it again."));
  });

  it("asks before making a super admin", async () => {
    const dialog = await openDialog();
    await fill(dialog);
    await userEvent.click(dialog.getByRole("radio", { name: /Super admin/ }));
    await userEvent.click(dialog.getByRole("button", { name: "Send invite" }));

    const confirm = within(await screen.findByRole("dialog", { name: /Create a Super Admin/ }));
    expect(createCalls()).toHaveLength(0);
    await userEvent.click(confirm.getByRole("button", { name: "Yes, Create Super Admin" }));

    await waitFor(() => expect(createCalls()).toHaveLength(1));
    expect((createCalls()[0][1] as { body: { role: string } }).body.role).toBe("super_admin");
  });

  it("checks the name and email before sending", async () => {
    const dialog = await openDialog();
    await userEvent.type(dialog.getByLabelText("Email"), "nope");
    await userEvent.click(dialog.getByRole("button", { name: "Send invite" }));

    expect(dialog.getByText("Enter a valid email address.")).toBeInTheDocument();
    expect(dialog.getByText("First name must be at least 2 characters.")).toBeInTheDocument();
    expect(createCalls()).toHaveLength(0);
  });

  it("sends the old add-admin page to the team tab with the dialog open", async () => {
    render(<AddToTeamRedirect />);

    await waitFor(() => expect(nav.url).toBe("tab=team&add=1"));
  });
});

describe("Reset password page after an invite", () => {
  const resetAndFinish = async (query: string) => {
    nav.url = query;
    vi.spyOn(webApiClient, "post").mockResolvedValue({});
    render(<ResetPasswordPage />);
    const fields = await screen.findAllByPlaceholderText("******");
    await userEvent.type(fields[0], "goodpass123");
    await userEvent.type(fields[1], "goodpass123");
    await userEvent.click(screen.getByRole("button", { name: "Reset Password" }));
    return screen.findByRole("link", { name: "Login Now" });
  };

  it("returns a new team member to the admin sign-in when the link says next=admin", async () => {
    expect(await resetAndFinish("token=t&email=a%40b.c&next=admin")).toHaveAttribute("href", "/admin/login");
  });

  it("ignores any other next value, so the link can't redirect elsewhere", async () => {
    expect(await resetAndFinish("token=t&email=a%40b.c&next=https%3A%2F%2Fevil.example")).toHaveAttribute("href", "/login");
  });
});
