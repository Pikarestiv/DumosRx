import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const { getMock, putMock, useSearchParamsMock } = vi.hoisted(() => ({
  getMock: vi.fn(),
  putMock: vi.fn(),
  useSearchParamsMock: vi.fn(() => new URLSearchParams()),
}));

vi.mock("next/navigation", () => ({
  useSearchParams: useSearchParamsMock,
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/lib/api/base-client", () => ({
  apiClient: {
    get: getMock,
    put: putMock,
  },
}));

vi.mock("@/lib/api/client", () => ({
  webApiClient: {
    getSystemConfig: async (key: string) => {
      const { data } = await getMock(`/system-configs/${key}`);
      return data.data;
    },
    updateSystemConfig: async (key: string, value: unknown) => {
      const { data } = await putMock(`/admin/system-configs/${key}`, { value });
      return data.data;
    },
    register: vi.fn(),
  },
}));

import { SecurityConfigTab } from "@/components/admin/views/security-config-tab";
import { RegisterForm } from "@/components/auth/register-form";

describe("Admin public registration toggle & paused signup Contact Us view", () => {
  beforeEach(() => {
    cleanup();
    getMock.mockReset();
    putMock.mockReset();
  });

  it("loads and saves Allow Public Self-Registration in SecurityConfigTab", async () => {
    getMock.mockImplementation((url: string) => {
      if (url === "/system-configs/require_email_verification") {
        return Promise.resolve({ data: { success: true, data: false } });
      }
      if (url === "/system-configs/public_registration_enabled") {
        return Promise.resolve({ data: { success: true, data: true } });
      }
      return Promise.resolve({ data: { success: true, data: null } });
    });
    putMock.mockResolvedValue({ data: { success: true, data: false } });

    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <SecurityConfigTab />
      </QueryClientProvider>,
    );

    const toggle = await screen.findByRole("switch", { name: /allow public self-registration/i });
    expect(toggle.getAttribute("aria-checked")).toBe("true");

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-checked")).toBe("false");

    fireEvent.click(screen.getByRole("button", { name: /save configuration/i }));

    await waitFor(() => {
      expect(putMock).toHaveBeenCalledWith("/admin/system-configs/public_registration_enabled", {
        value: false,
      });
    });
  });

  it("shows Contact Support and Email Us when public registration is paused", async () => {
    getMock.mockResolvedValue({ data: { success: true, data: false } });

    render(<RegisterForm />);

    expect(await screen.findByText(/account creation is by request/i)).toBeTruthy();
    const supportLink = screen.getByRole("link", { name: /contact support/i });
    expect(supportLink.getAttribute("href")).toBe("/support");
    const emailLink = screen.getByRole("link", { name: /email us/i });
    expect(emailLink.getAttribute("href")).toContain("mailto:support@dumosrx.com");
    expect(screen.queryByRole("button", { name: /create secure account/i })).toBeNull();
  });
});
