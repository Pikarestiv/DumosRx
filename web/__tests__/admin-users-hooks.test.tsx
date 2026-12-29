import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useAdminUser, useAdminUsers, USERS_PER_PAGE } from "@/lib/api/admin-hooks-users";
import { webApiClient } from "@/lib/api/client";
import { exportAllUsers } from "@/lib/admin-user-export";

vi.mock("@/lib/admin-metrics-export", () => ({ downloadCsv: vi.fn() }));

const request = vi.spyOn(webApiClient, "request");
const urls = () => request.mock.calls.map((call) => String(call[0]));

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>{children}</QueryClientProvider>
);

const row = { id: "u-7", name: "Ifeanyi Zobia", email: "zobia@example.com", role: "Store Owner", status: "Active" };

describe("Users list and detail requests", () => {
  beforeEach(() => {
    request.mockReset();
  });

  it("asks for 50 owners at a time and forwards the sign-in filter", async () => {
    request.mockResolvedValue({ data: [], meta: { current_page: 1, last_page: 1, total: 0 } } as never);
    renderHook(() => useAdminUsers(1, "zobia", "", "owners", { signedIn: "never", perPage: USERS_PER_PAGE }), { wrapper });

    await waitFor(() => expect(request).toHaveBeenCalled());
    const query = new URLSearchParams(urls()[0].split("?")[1]);
    expect(query.get("per_page")).toBe("50");
    expect(query.get("signed_in")).toBe("never");
    expect(query.get("account_type")).toBe("owners");
    expect(query.get("search")).toBe("zobia");
  });

  it("keeps the last results only for the Users page, and only within the same tab", async () => {
    const pending = new Map<string, (value: unknown) => void>();
    request.mockImplementation(((url: string) =>
      url.includes("search=first") ? Promise.resolve({ data: [row] }) : new Promise((resolve) => pending.set(url, resolve))) as never);

    const picker = renderHook(({ search }) => useAdminUsers(1, search, "", "owners"), { wrapper, initialProps: { search: "first" } });
    await waitFor(() => expect(picker.result.current.data?.data).toHaveLength(1));
    picker.rerender({ search: "second" });
    await waitFor(() => expect(picker.result.current.isLoading).toBe(true));
    expect(picker.result.current.data).toBeUndefined();

    const page = renderHook(({ search, type }: { search: string; type: "owners" | "platform" }) => useAdminUsers(1, search, "", type, { keepPreviousWithinType: true }), {
      wrapper,
      initialProps: { search: "first", type: "owners" },
    });
    await waitFor(() => expect(page.result.current.data?.data).toHaveLength(1));
    page.rerender({ search: "second", type: "owners" });
    await waitFor(() => expect(page.result.current.isPlaceholderData).toBe(true));
    expect(page.result.current.data?.data).toHaveLength(1);
    page.rerender({ search: "second", type: "platform" });
    await waitFor(() => expect(page.result.current.data).toBeUndefined());
  });

  it("reads one person from the detail endpoint", async () => {
    request.mockResolvedValue({ data: { ...row, sign_in: { last_login_at: null, devices: 2 } } } as never);
    const { result } = renderHook(() => useAdminUser("u-7"), { wrapper });

    await waitFor(() => expect(result.current.data?.sign_in?.devices).toBe(2));
    expect(urls()).toEqual(["admin/users/u-7"]);
  });

  it("falls back to the list search on an older server without the detail endpoint", async () => {
    request.mockImplementation((url: string) =>
      url === "admin/users/u-7"
        ? Promise.reject({ response: { status: 405 } })
        : Promise.resolve({ data: [{ ...row, id: "u-70" }, row] } as never),
    );
    const { result } = renderHook(() => useAdminUser("u-7"), { wrapper });

    await waitFor(() => expect(result.current.data?.id).toBe("u-7"));
    expect(urls()[1]).toContain("search=u-7");
  });

  it("treats a 404 as nobody found rather than an error", async () => {
    request.mockImplementation(() => Promise.reject({ response: { status: 404 } }));
    const { result } = renderHook(() => useAdminUser("gone"), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toBeNull();
    expect(urls()).toEqual(["admin/users/gone"]);
  });

  it("surfaces any other failure as an error", async () => {
    request.mockImplementation(() => Promise.reject({ response: { status: 500 } }));
    const { result } = renderHook(() => useAdminUser("u-7"), { wrapper });

    await waitFor(() => expect(result.current.isError).toBe(true));
  });

  it("exports with the same sign-in filter the list shows", async () => {
    request.mockResolvedValue({ rows: [row], meta: { current_page: 1, last_page: 1, total: 1 } } as never);

    await exportAllUsers({ search: "", accountType: "owners", signedIn: "stale_30d" });

    expect(urls()[0]).toContain("signed_in=stale_30d");
  });
});
