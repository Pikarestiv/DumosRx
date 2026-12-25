import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MailsTab } from "@/components/admin/views/mails-tab";
import { Toaster } from "sonner";
import { useAdminAuthStore } from "@/lib/store/use-admin-auth-store";
import { insertAtSelection } from "@/lib/admin/mail-placeholders";

const { request } = vi.hoisted(() => ({ request: vi.fn() }));

vi.mock("@/lib/api/client", () => ({ webApiClient: { request } }));
vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });

const renderTab = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
      <MailsTab />
      <Toaster />
    </QueryClientProvider>,
  );

describe("insertAtSelection", () => {
  it("replaces the selected text and puts the cursor after the token", () => {
    expect(insertAtSelection("Dear X, hi", "{{first_name}}", 5, 6)).toEqual({ text: "Dear {{first_name}}, hi", cursor: 19 });
  });

  it("clamps an out-of-range or inverted selection to the text", () => {
    expect(insertAtSelection("Hi ", "{{name}}", 99, 99)).toEqual({ text: "Hi {{name}}", cursor: 11 });
    expect(insertAtSelection("ab", "{{name}}", 2, 0)).toEqual({ text: "ab{{name}}", cursor: 10 });
    expect(insertAtSelection("", "{{name}}", -1, -1)).toEqual({ text: "{{name}}", cursor: 8 });
  });
});

describe("MailsTab placeholders", () => {
  beforeEach(() => {
    useAdminAuthStore.setState({
      user: { id: "a1", first_name: "Ada", last_name: "Min", email: "admin@dumosrx.com", role: "super_admin" },
    });
    request.mockReset();
    request.mockImplementation((path: string) => {
      if (path.startsWith("admin/mail/recipient-count")) return Promise.resolve({ count: 3 });
      if (path === "admin/mail/preview") {
        return Promise.resolve({ data: { subject: "Hi", html: "<p>Hi Ada</p>", unknown_placeholders: ["{{nick}}"] } });
      }
      return Promise.resolve({ success: true });
    });
  });

  it("inserts a placeholder at the cursor in the message body", async () => {
    const user = userEvent.setup();
    renderTab();
    const body = screen.getByLabelText("Message Body") as HTMLTextAreaElement;

    await user.type(body, "Dear , thanks");
    body.setSelectionRange(5, 5);
    await user.click(screen.getByRole("button", { name: "Insert First name" }));

    expect(body).toHaveValue("Dear {{first_name}}, thanks");
  });

  it("warns about unknown placeholders the preview reports and clears the warning on edit", async () => {
    const user = userEvent.setup();
    renderTab();

    await user.type(screen.getByLabelText("Email Subject"), "Hi");
    await user.type(screen.getByLabelText("Message Body"), "Hello nick");
    await user.click(screen.getByRole("button", { name: /preview email/i }));

    expect(await screen.findByText(/will be sent as typed: {{nick}}/)).toHaveAttribute("role", "alert");

    await user.type(screen.getByLabelText("Message Body"), "!");
    await waitFor(() => expect(screen.queryByText(/will be sent as typed/)).not.toBeInTheDocument());
  });
});
