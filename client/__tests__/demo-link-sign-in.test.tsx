import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, act } from "@testing-library/react";
import DemoPage from "@/app/demo/page";
import { getStoredActiveStoreId } from "@/lib/storage-keys";

const {
  routerReplaceMock,
  loginMock,
  linkWithTokenMock,
  consumeDemoLinkMock,
  syncMock,
  getTotalUserCountMock,
  getLocalStoresMock,
} = vi.hoisted(() => ({
  routerReplaceMock: vi.fn(),
  loginMock: vi.fn(() => Promise.resolve(true)),
  linkWithTokenMock: vi.fn(),
  consumeDemoLinkMock: vi.fn(),
  syncMock: vi.fn(),
  getTotalUserCountMock: vi.fn(() => Promise.resolve(1)),
  getLocalStoresMock: vi.fn(() => Promise.resolve([] as { id: string; name: string }[])),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: routerReplaceMock, push: routerReplaceMock }),
}));

vi.mock("@/lib/context/auth-context", () => ({
  useAuth: () => ({ login: loginMock, linkWithToken: linkWithTokenMock }),
}));

vi.mock("@/lib/db/core", () => ({ setActiveStoreId: vi.fn() }));

vi.mock("@/lib/db/queries/setup", () => ({
  getTotalUserCount: () => getTotalUserCountMock(),
  getLocalStores: () => getLocalStoresMock(),
}));

vi.mock("@/lib/db/sync-engine", () => ({
  sync: (...args: unknown[]) => syncMock(...args),
}));

vi.mock("@/lib/api/client", () => ({
  apiClient: { consumeDemoLink: (key: string) => consumeDemoLinkMock(key) },
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}));

const session = {
  token: "1|owner-token",
  store_id: "store-demo",
  user: { id: "owner-1", email: "demo-owner@example.com", name: "Demo Owner", role: "store_owner" },
};

async function openDemoLink(hash: string) {
  window.history.replaceState({}, "", `/demo${hash}`);
  render(<DemoPage />);
  await act(async () => {
    await vi.runAllTimersAsync();
  });
}

describe("/demo permanent demo link sign-in", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    localStorage.clear();
    getTotalUserCountMock.mockResolvedValue(1);
    getLocalStoresMock.mockResolvedValue([]);
    consumeDemoLinkMock.mockResolvedValue(session);
    syncMock.mockImplementation((_m: unknown, _s: unknown, onReady?: (ok: boolean) => void) => {
      onReady?.(true);
      return Promise.resolve({ success: true });
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("restores the demo store on a fresh browser and lands the owner on the dashboard", async () => {
    await openDemoLink("#key=abc%2Bkey");

    expect(consumeDemoLinkMock).toHaveBeenCalledWith("abc+key");
    expect(window.location.hash).toBe("");
    expect(linkWithTokenMock).toHaveBeenCalledWith("1|owner-token");
    expect(getStoredActiveStoreId()).toBe("store-demo");
    expect(syncMock).toHaveBeenCalledWith(true, true, expect.any(Function));
    expect(loginMock).toHaveBeenCalledWith("demo-owner@example.com");
    expect(routerReplaceMock).toHaveBeenCalledWith("/dashboard");
  });

  it("re-opening the link on a browser that already holds the demo store signs straight in", async () => {
    getLocalStoresMock.mockResolvedValue([{ id: "store-demo", name: "Demo Pharmacy" }]);

    await openDemoLink("#key=abc");

    expect(routerReplaceMock).toHaveBeenCalledWith("/dashboard");
  });

  it("shows a friendly error for a link the server no longer accepts", async () => {
    consumeDemoLinkMock.mockRejectedValue(new Error("This demo link is no longer valid."));

    await openDemoLink("#key=revoked");

    expect(screen.getByText("This demo link is no longer valid")).toBeTruthy();
    expect(linkWithTokenMock).not.toHaveBeenCalled();
    expect(routerReplaceMock).not.toHaveBeenCalled();
  });

  it("shows the same error when the fragment carries no key", async () => {
    await openDemoLink("");

    expect(screen.getByText("This demo link is no longer valid")).toBeTruthy();
    expect(consumeDemoLinkMock).not.toHaveBeenCalled();
  });

  it("refuses to replace another store's data already on this browser", async () => {
    getLocalStoresMock.mockResolvedValue([{ id: "real-pharmacy", name: "Real Pharmacy" }]);

    await openDemoLink("#key=abc");

    expect(screen.getByText(/already set up for another store/i)).toBeTruthy();
    expect(linkWithTokenMock).not.toHaveBeenCalled();
    expect(syncMock).not.toHaveBeenCalled();
    expect(getStoredActiveStoreId()).toBeNull();
  });

  it("reports a failed demo data download instead of an empty app", async () => {
    syncMock.mockImplementation((_m: unknown, _s: unknown, onReady?: (ok: boolean) => void) => {
      onReady?.(false);
      return Promise.resolve({ success: false, error: "server unreachable" });
    });

    await openDemoLink("#key=abc");

    expect(screen.getByText(/could not load the demo store/i)).toBeTruthy();
    expect(routerReplaceMock).not.toHaveBeenCalled();
  });
});
