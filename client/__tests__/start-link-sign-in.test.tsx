import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, act } from "@testing-library/react";
import StartPage from "@/app/start/page";
import DemoAliasPage from "@/app/demo/page";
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

const CHROME_ANDROID =
  "Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.81 Mobile Safari/537.36";
const WHATSAPP_ANDROID =
  "Mozilla/5.0 (Linux; Android 14; SM-A546E Build/UP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.81 Mobile Safari/537.36 WhatsApp/2.24.25.78";
const FACEBOOK_IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/490.0.0.40.107]";

function setUserAgent(ua: string) {
  Object.defineProperty(window.navigator, "userAgent", { value: ua, configurable: true });
}

async function openLink(hash: string, { path = "/start", Page = StartPage } = {}) {
  window.history.replaceState({}, "", `${path}${hash}`);
  render(<Page />);
  await act(async () => {
    await vi.runAllTimersAsync();
  });
}

describe("/start sign-in link (demo and one-time)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    localStorage.clear();
    setUserAgent(CHROME_ANDROID);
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
    await openLink("#key=abc%2Bkey");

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

    await openLink("#key=abc");

    expect(routerReplaceMock).toHaveBeenCalledWith("/dashboard");
  });

  it("shows a friendly error for a link the server no longer accepts", async () => {
    consumeDemoLinkMock.mockRejectedValue(new Error("This link is no longer valid or has already been used."));

    await openLink("#key=used");

    expect(screen.getByText(/no longer valid or has already been used\. Ask for a new one\./)).toBeTruthy();
    expect(linkWithTokenMock).not.toHaveBeenCalled();
    expect(routerReplaceMock).not.toHaveBeenCalled();
  });

  it("shows the same error when the fragment carries no key", async () => {
    await openLink("");

    expect(screen.getByText(/no longer valid or has already been used/)).toBeTruthy();
    expect(consumeDemoLinkMock).not.toHaveBeenCalled();
  });

  it("refuses to replace another store's data already on this browser", async () => {
    getLocalStoresMock.mockResolvedValue([{ id: "real-pharmacy", name: "Real Pharmacy" }]);

    await openLink("#key=abc");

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

    await openLink("#key=abc");

    expect(screen.getByText(/could not load the store/i)).toBeTruthy();
    expect(routerReplaceMock).not.toHaveBeenCalled();
  });

  it("keeps the old /demo route working as an alias", async () => {
    await openLink("#key=abc", { path: "/demo", Page: DemoAliasPage });

    expect(consumeDemoLinkMock).toHaveBeenCalledWith("abc");
    expect(routerReplaceMock).toHaveBeenCalledWith("/dashboard");
  });

  it.each([
    ["WhatsApp on Android", WHATSAPP_ANDROID, /Chrome on your Android phone/],
    ["Facebook on iPhone", FACEBOOK_IPHONE, /Safari on your iPhone or iPad/],
  ])("does not spend the key inside %s and points at the right browser", async (_label, ua, advice) => {
    setUserAgent(ua);

    await openLink("#key=one-time");

    expect(consumeDemoLinkMock).not.toHaveBeenCalled();
    expect(linkWithTokenMock).not.toHaveBeenCalled();
    expect(window.location.hash).toBe("#key=one-time");
    expect(screen.getByText(advice)).toBeTruthy();
  });

  it("copies the full link, key included, from the in-app browser screen", async () => {
    setUserAgent(WHATSAPP_ANDROID);
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await openLink("#key=one-time");

    await act(async () => {
      screen.getByRole("button", { name: /copy link/i }).click();
      await vi.runAllTimersAsync();
    });

    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/start#key=one-time`);
    expect(screen.getByRole("button", { name: /link copied/i })).toBeTruthy();
  });
});
