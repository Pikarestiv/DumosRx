import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { toast } from "sonner";
import type { AxiosAdapter } from "axios";
import { webApiClient } from "@/lib/api/client";
import { apiClient } from "@/lib/api/base-client";
import { useResetUserPasswordMutation } from "@/lib/api/admin-hooks";
import { ResetPasswordDialog } from "@/components/admin/users/reset-password-dialog";
import type { AdminUser } from "@/lib/types/admin";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const request = vi.spyOn(webApiClient, "request");

const owner: AdminUser = {
  id: "user-ada",
  name: "Ada Nest",
  email: "ada@nestagidi.com",
  role: "Store Owner",
  role_slug: "store_owner",
  status: "Active",
  is_store_owner: true,
  store_id: "store-nest-agidi",
};

function Harness({ target, onOpenChange, setSelectedUser }: { target: AdminUser; onOpenChange: (open: boolean) => void; setSelectedUser: (u: AdminUser | null) => void }) {
  const mutation = useResetUserPasswordMutation();
  return (
    <ResetPasswordDialog
      isOpen
      onOpenChange={onOpenChange}
      selectedUser={target}
      setSelectedUser={setSelectedUser}
      resetPasswordMutation={mutation}
    />
  );
}

function renderDialog(target: AdminUser = owner) {
  const onOpenChange = vi.fn();
  const setSelectedUser = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <Harness target={target} onOpenChange={onOpenChange} setSelectedUser={setSelectedUser} />
    </QueryClientProvider>,
  );
  return { onOpenChange, setSelectedUser };
}

describe("admin New password dialog", () => {
  beforeEach(() => {
    request.mockReset();
    vi.mocked(toast.success).mockReset();
    vi.mocked(toast.error).mockReset();
  });

  it("says a link is sent, not a password", () => {
    renderDialog();

    expect(screen.getByText(/Sends the owner a link to choose a new one\./)).toBeInTheDocument();
    expect(screen.getByText("ada@nestagidi.com")).toBeInTheDocument();
    expect(screen.queryByText(/temporary password/i)).not.toBeInTheDocument();
    expect(screen.getByText(/current password keeps working until they use the link/i)).toBeInTheDocument();
    expect(screen.getByText(/If the login may be compromised, also turn off their sign-in\./)).toBeInTheDocument();
  });

  it("names a staff member as such", () => {
    renderDialog({ ...owner, role: "Cashier", role_slug: "cashier", is_store_owner: false, store_id: "store-nest-agidi" });

    expect(screen.getByText(/Sends this staff member a link to choose a new one\./)).toBeInTheDocument();
    expect(screen.queryByText(/the owner/)).not.toBeInTheDocument();
  });

  it("addresses a platform account without calling it an owner", () => {
    renderDialog({ ...owner, role: "Platform Admin", role_slug: "platform_admin", is_store_owner: false, store_id: null });

    expect(screen.getByText(/Sends them a link to choose a new one\./)).toBeInTheDocument();
    expect(screen.queryByText(/the owner|staff member/)).not.toBeInTheDocument();
  });

  it("sends the link, confirms the address and closes without showing any password", async () => {
    request.mockResolvedValue({ message: "Reset link sent to ada@nestagidi.com", email: "ada@nestagidi.com", temp_password: null } as never);
    const user = userEvent.setup();
    const { onOpenChange, setSelectedUser } = renderDialog();

    await user.click(screen.getByRole("button", { name: "Send reset link" }));

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Reset link sent to ada@nestagidi.com"));
    expect(request).toHaveBeenCalledWith("admin/users/user-ada/reset-password", { method: "POST" });
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(setSelectedUser).toHaveBeenCalledWith(null);
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("shows the server's reason when the user has no email", async () => {
    request.mockRejectedValue(new Error("This user has no email address, so a reset link cannot be sent."));
    const user = userEvent.setup();
    const { onOpenChange } = renderDialog();

    await user.click(screen.getByRole("button", { name: "Send reset link" }));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Action Failed", {
        description: "This user has no email address, so a reset link cannot be sent.",
      }),
    );
    expect(toast.success).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it("shows the reason from a real 422 response passed through the API client", async () => {
    const realRequest = Object.getPrototypeOf(webApiClient).request as typeof webApiClient.request;
    request.mockImplementation((...args) => realRequest.apply(webApiClient, args));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const original = apiClient.defaults.adapter;
    const seen: string[] = [];
    apiClient.defaults.adapter = ((config) => {
      seen.push(`${config.method} ${config.url}`);
      return Promise.reject(
        Object.assign(new Error("Request failed with status code 422"), {
          config,
          isAxiosError: true,
          response: { status: 422, data: { message: "This user has no email address, so a reset link cannot be sent.", errors: {} }, config, headers: {}, statusText: "" },
        }),
      );
    }) as AxiosAdapter;
    try {
      const user = userEvent.setup();
      const { onOpenChange } = renderDialog();

      await user.click(screen.getByRole("button", { name: "Send reset link" }));

      await waitFor(() =>
        expect(toast.error).toHaveBeenCalledWith("Action Failed", {
          description: "This user has no email address, so a reset link cannot be sent.",
        }),
      );
      expect(seen).toContain("post admin/users/user-ada/reset-password");
      expect(toast.success).not.toHaveBeenCalled();
      expect(onOpenChange).not.toHaveBeenCalled();
    } finally {
      apiClient.defaults.adapter = original;
      vi.mocked(console.error).mockRestore();
    }
  });

  it("still confirms and closes when the response has neither a password nor an email", async () => {
    request.mockResolvedValue({ message: "Password reset forced successfully" } as never);
    const user = userEvent.setup();
    const { onOpenChange } = renderDialog({ ...owner, email: "" });

    await user.click(screen.getByRole("button", { name: "Send reset link" }));

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Reset link sent"));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("sends one link when the button is double-clicked", async () => {
    request.mockReturnValue(new Promise(() => {}) as never);
    const user = userEvent.setup();
    renderDialog();

    await user.dblClick(screen.getByRole("button", { name: "Send reset link" }));

    expect(request).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.getByRole("button", { name: "Send reset link" })).toBeDisabled());
  });
});
