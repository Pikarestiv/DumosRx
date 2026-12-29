import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ReactNode } from "react";
import { renderHook, act, waitFor, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useStoreDemoLink } from "@/hooks/use-store-demo-link";
import { StoreRowActions } from "@/components/admin/stores/store-row-actions";
import { DemoSlugDialog } from "@/components/admin/stores/demo-slug-dialog";
import type { AdminStoreSummary } from "@/lib/types/admin";
import type { AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";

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
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false, gcTime: 0 } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

describe("useStoreDemoLink", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    environment.name = "Production Server";
    environment.appUrl = "https://app.dumosrx.com";
    writeText.mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  });

  it("copies an app /start link carrying the key in the fragment", async () => {
    mockRequest.mockResolvedValue({ key: "abc+/=key" });
    const { result } = renderHook(() => useStoreDemoLink(), { wrapper });

    act(() => result.current.copyDemoLink(demoStore));

    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith("https://app.dumosrx.com/start#key=abc%2B%2F%3Dkey"),
    );
    expect(mockRequest).toHaveBeenCalledWith("admin/stores/store-demo/demo-link", {
      method: "POST",
      body: { regenerate: false },
    });
    expect(mockToast.success).toHaveBeenCalled();
  });

  it("only rotates the key after the regenerate confirmation", async () => {
    mockRequest.mockResolvedValue({ key: "rotated" });
    const { result } = renderHook(() => useStoreDemoLink(), { wrapper });

    act(() => result.current.requestRegenerate(demoStore));
    expect(result.current.regenerateTarget).toEqual(demoStore);
    expect(mockRequest).not.toHaveBeenCalled();

    act(() => result.current.confirmRegenerate());

    await waitFor(() => expect(writeText).toHaveBeenCalledWith("https://app.dumosrx.com/start#key=rotated"));
    expect(mockRequest).toHaveBeenCalledWith("admin/stores/store-demo/demo-link", {
      method: "POST",
      body: { regenerate: true },
    });
    expect(result.current.regenerateTarget).toBeNull();
  });

  it("warns when a non-production API would hand out a production app link", async () => {
    environment.name = "Local Server";
    mockRequest.mockResolvedValue({ key: "k" });
    const { result } = renderHook(() => useStoreDemoLink(), { wrapper });

    act(() => result.current.copyDemoLink(demoStore));

    await waitFor(() => expect(mockToast.warning).toHaveBeenCalled());
    expect(mockToast.success).not.toHaveBeenCalled();
  });

  it("shows the link when the clipboard is unavailable", async () => {
    writeText.mockRejectedValue(new Error("denied"));
    mockRequest.mockResolvedValue({ key: "k" });
    const { result } = renderHook(() => useStoreDemoLink(), { wrapper });

    act(() => result.current.copyDemoLink(demoStore));

    await waitFor(() =>
      expect(mockToast.info).toHaveBeenCalledWith(expect.any(String), {
        description: "https://app.dumosrx.com/start#key=k",
      }),
    );
  });

  it.each([
    [true, true, true],
    [false, true, false],
    [true, false, false],
  ])("row menu offers demo link actions (is_demo=%s, canImpersonate=%s) -> %s", async (isDemo, canImpersonate, shown) => {
    const user = userEvent.setup();
    const noop = vi.fn();
    render(
      <StoreRowActions
        store={{ ...demoStore, is_demo: isDemo }}
        isSuperAdmin={false}
        canGrantTrials={false}
        canImpersonate={canImpersonate}
        canManageAccountStatus={false}
        pendingStoreId={null}
        router={{ push: noop } as unknown as AppRouterInstance}
        handleImpersonate={noop}
        handleViewBilling={noop}
        handleCopyDemoLink={noop}
        handleRegenerateDemoLink={noop}
        handleSetDemoSlug={noop}
        handleCopyOnboardingLink={noop}
        setSelectedStore={noop}
        setIsSuspendDialogOpen={noop}
        setIsTrialDialogOpen={noop}
        setIsActivatePlanDialogOpen={noop}
        handleUnsuspend={noop}
        handleToggleDemo={noop}
        handleArchive={noop}
        handleRestore={noop}
        handlePurge={noop}
      />,
    );

    await user.click(screen.getByRole("button", { name: /actions for demo pharmacy/i }));

    expect(screen.queryByRole("menuitem", { name: /copy demo link/i }) !== null).toBe(shown);
    expect(screen.queryByRole("menuitem", { name: /regenerate demo link/i }) !== null).toBe(shown);
    expect(screen.queryByRole("menuitem", { name: /set memorable demo link/i }) !== null).toBe(shown);
    expect(screen.queryByRole("menuitem", { name: /one-time sign-in link/i }) !== null).toBe(
      !isDemo && canImpersonate,
    );
  });

  it("copies a fresh one-time /start link for a real store and says it expires and works once", async () => {
    mockRequest.mockResolvedValueOnce({ key: "first", expires_in: 1800 }).mockResolvedValueOnce({ key: "second", expires_in: 1800 });
    const realStore = { ...demoStore, id: "store-real", name: "Real Pharmacy", is_demo: false };
    const { result } = renderHook(() => useStoreDemoLink(), { wrapper });

    act(() => result.current.copyOnboardingLink(realStore));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("https://app.dumosrx.com/start#key=first"));
    act(() => result.current.copyOnboardingLink(realStore));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("https://app.dumosrx.com/start#key=second"));

    expect(mockRequest).toHaveBeenCalledWith("admin/stores/store-real/onboarding-link", { method: "POST" });
    expect(mockToast.success).toHaveBeenLastCalledWith(expect.any(String), {
      description: expect.stringMatching(/expires in 30 minutes.*works once/i),
    });
  });

  it("does not warn on the dev API when the app link already points at the dev app", async () => {
    environment.name = "Staging / Dev Server";
    environment.appUrl = "https://app.dev.dumosrx.com";
    mockRequest.mockResolvedValue({ key: "k", expires_in: 1800 });
    const { result } = renderHook(() => useStoreDemoLink(), { wrapper });

    act(() => result.current.copyOnboardingLink({ ...demoStore, is_demo: false }));

    await waitFor(() => expect(writeText).toHaveBeenCalledWith("https://app.dev.dumosrx.com/start#key=k"));
    expect(mockToast.success).toHaveBeenCalled();
    expect(mockToast.warning).not.toHaveBeenCalled();
  });

  it("reports a refused request without touching the clipboard", async () => {
    mockRequest.mockRejectedValue(new Error("Demo links are only available for demo stores."));
    const { result } = renderHook(() => useStoreDemoLink(), { wrapper });

    act(() => result.current.copyDemoLink(demoStore));

    await waitFor(() =>
      expect(mockToast.error).toHaveBeenCalledWith(expect.any(String), {
        description: "Demo links are only available for demo stores.",
      }),
    );
    expect(writeText).not.toHaveBeenCalled();
  });

  describe("memorable demo slug", () => {
    beforeEach(() => {
      environment.name = "Staging / Dev Server";
      environment.appUrl = "https://app.dev.dumosrx.com";
    });

    it("is not offered against the production API", () => {
      environment.name = "Production Server";
      const { result } = renderHook(() => useStoreDemoLink(), { wrapper });

      expect(result.current.requestSlug).toBeUndefined();
    });

    it("saves the slug and copies the /start/<slug> link", async () => {
      mockRequest.mockResolvedValue({ key: "k", slug: "demo-pharmacy" });
      const { result } = renderHook(() => useStoreDemoLink(), { wrapper });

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
      const { result } = renderHook(() => useStoreDemoLink(), { wrapper });

      act(() => result.current.requestSlug?.({ ...demoStore, demo_slug: "old-slug" }));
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
      const { result } = renderHook(() => useStoreDemoLink(), { wrapper });

      act(() => result.current.requestSlug?.(demoStore));
      act(() => result.current.saveSlug("taken-slug"));

      await waitFor(() =>
        expect(mockToast.error).toHaveBeenCalledWith(expect.any(String), { description: "The slug has already been taken." }),
      );
      expect(result.current.slugTarget).toEqual(demoStore);
      expect(writeText).not.toHaveBeenCalled();
    });

    it("dialog prefills the current slug, lowercases input and blocks an invalid slug", async () => {
      const user = userEvent.setup();
      const onSave = vi.fn();
      render(
        <DemoSlugDialog store={{ ...demoStore, demo_slug: "old-slug" }} isPending={false} onOpenChange={vi.fn()} onSave={onSave} />,
      );

      const input = screen.getByLabelText("Slug");
      expect((input as HTMLInputElement).value).toBe("old-slug");

      await user.clear(input);
      await user.type(input, "Bad--Slug");
      expect(screen.getByRole("button", { name: /save & copy link/i }).hasAttribute("disabled")).toBe(true);

      await user.clear(input);
      await user.type(input, "Demo-Pharmacy");
      await user.click(screen.getByRole("button", { name: /save & copy link/i }));
      expect(onSave).toHaveBeenCalledWith("demo-pharmacy");
    });
  });
});
