import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { toast } from "sonner";
import { webApiClient } from "@/lib/api/client";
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
};

function Harness({ onOpenChange, setSelectedUser }: { onOpenChange: (open: boolean) => void; setSelectedUser: (u: AdminUser | null) => void }) {
  const mutation = useResetUserPasswordMutation();
  return (
    <ResetPasswordDialog
      isOpen
      onOpenChange={onOpenChange}
      selectedUser={owner}
      setSelectedUser={setSelectedUser}
      resetPasswordMutation={mutation}
    />
  );
}

function renderDialog() {
  const onOpenChange = vi.fn();
  const setSelectedUser = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <Harness onOpenChange={onOpenChange} setSelectedUser={setSelectedUser} />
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
});
