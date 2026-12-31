import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ReactNode } from "react";
import { renderHook, act, waitFor, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useDemoSlug } from "@/hooks/use-demo-slug";
import { DemoSlugDialog } from "@/components/admin/stores/demo-slug-dialog";
import type { AdminStoreSummary } from "@/lib/types/admin";

const { mockRequest, mockToast, environment } = vi.hoisted(() => ({
  mockRequest: vi.fn(),
  mockToast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
  environment: { name: "Production Server", appUrl: "https://app.dumosrx.com" },
}));

vi.mock("sonner", () => ({ toast: mockToast }));

vi.mock("@/lib/api/client", () => ({
  webApiClient: { request: mockRequest },
}));

vi.mock("@/components/ui/server-selector", () => ({
  getCurrentEnvironmentName: () => environment.name,
  ServerSelector: () => null,
}));

vi.mock("@/lib/constants", async () => {
  const actual = await vi.importActual<typeof import("@/lib/constants")>("@/lib/constants");
  return { ...actual, APP_URL: "https://app.dumosrx.com", getAppURL: () => environment.appUrl };
});

const demoStore = { id: "store-demo", name: "Demo Pharmacy", is_demo: true } as AdminStoreSummary;
const writeText = vi.fn();

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

describe("memorable demo slug", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    writeText.mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    environment.name = "Staging / Dev Server";
    environment.appUrl = "https://app.dev.dumosrx.com";
  });

  it("is not offered against the production API", () => {
    environment.name = "Production Server";
    const { result } = renderHook(() => useDemoSlug(), { wrapper });

    expect(result.current.requestSlug).toBeUndefined();
  });

  it("saves the slug and copies the /start/<slug> link", async () => {
    mockRequest.mockResolvedValue({ key: "k", slug: "demo-pharmacy" });
    const { result } = renderHook(() => useDemoSlug(), { wrapper });

    act(() => result.current.requestSlug?.(demoStore));
    act(() => result.current.saveSlug("demo-pharmacy"));

    await waitFor(() => expect(writeText).toHaveBeenCalledWith("https://app.dev.dumosrx.com/start/demo-pharmacy"));
    expect(mockRequest).toHaveBeenCalledWith("admin/stores/store-demo/demo-link", {
      method: "POST",
      body: { regenerate: false, slug: "demo-pharmacy" },
    });
    expect(result.current.slugTarget).toBeNull();
  });

  it("clears the slug when saved empty and copies nothing", async () => {
    mockRequest.mockResolvedValue({ key: "k", slug: null });
    const { result } = renderHook(() => useDemoSlug(), { wrapper });

    act(() => result.current.requestSlug?.(demoStore));
    act(() => result.current.saveSlug(""));

    await waitFor(() => expect(mockToast.success).toHaveBeenCalledWith("Memorable link removed", expect.anything()));
    expect(mockRequest).toHaveBeenCalledWith("admin/stores/store-demo/demo-link", {
      method: "POST",
      body: { regenerate: false, slug: null },
    });
    expect(writeText).not.toHaveBeenCalled();
  });

  it("keeps the dialog open and shows the server's reason when the slug is refused", async () => {
    mockRequest.mockRejectedValue(new Error("The slug has already been taken."));
    const { result } = renderHook(() => useDemoSlug(), { wrapper });

    act(() => result.current.requestSlug?.(demoStore));
    act(() => result.current.saveSlug("taken-slug"));

    await waitFor(() =>
      expect(mockToast.error).toHaveBeenCalledWith(expect.any(String), { description: "The slug has already been taken." }),
    );
    expect(result.current.slugTarget).toEqual(demoStore);
    expect(writeText).not.toHaveBeenCalled();
  });

  it("dialog prefills the slug it reads from the demo-link endpoint, lowercases input and blocks an invalid slug", async () => {
    mockRequest.mockResolvedValue({ slug: "old-slug" });
    const user = userEvent.setup();
    const onSave = vi.fn();
    render(<DemoSlugDialog store={demoStore} isPending={false} onOpenChange={vi.fn()} onSave={onSave} />, { wrapper });

    const input = await screen.findByLabelText("Slug");
    expect((input as HTMLInputElement).value).toBe("old-slug");
    expect(mockRequest).toHaveBeenCalledWith("admin/stores/store-demo/demo-link");

    await user.clear(input);
    await user.type(input, "Bad--Slug");
    expect(screen.getByRole("button", { name: /save & copy link/i }).hasAttribute("disabled")).toBe(true);

    await user.clear(input);
    await user.type(input, "Demo-Pharmacy");
    await user.click(screen.getByRole("button", { name: /save & copy link/i }));
    expect(onSave).toHaveBeenCalledWith("demo-pharmacy");
  });

  it("dialog offers no field and no save while the current slug can't be read", async () => {
    mockRequest.mockRejectedValue(new Error("This action is unauthorized."));
    render(<DemoSlugDialog store={demoStore} isPending={false} onOpenChange={vi.fn()} onSave={vi.fn()} />, { wrapper });

    expect(await screen.findByText("This action is unauthorized.")).toBeTruthy();
    expect(screen.queryByLabelText("Slug")).toBeNull();
    expect(screen.queryByRole("button", { name: /save & copy link|remove link/i })).toBeNull();
  });
});
