import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, act, fireEvent } from "@testing-library/react";
import StartPage from "@/app/start/page";
import { getStoredActiveStoreId } from "@/lib/storage-keys";

const {
  routerReplaceMock,
  loginMock,
  linkWithTokenMock,
  consumeDemoLinkMock,
  peekDemoLinkMock,
  clearDatabaseMock,
  unsyncedSummaryMock,
  syncMock,
  getTotalUserCountMock,
  getLocalStoresMock,
} = vi.hoisted(() => ({
  routerReplaceMock: vi.fn(),
  loginMock: vi.fn(() => Promise.resolve(true)),
  linkWithTokenMock: vi.fn(),
  consumeDemoLinkMock: vi.fn(),
  peekDemoLinkMock: vi.fn(),
  clearDatabaseMock: vi.fn(() => Promise.resolve()),
  unsyncedSummaryMock: vi.fn(() => Promise.resolve({ sales: 0, salesTotal: 0, otherChanges: 0, currency: "NGN" })),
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

vi.mock("@/lib/db/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db/core")>()),
  setActiveStoreId: vi.fn(),
  clearDatabaseForNewStore: () => clearDatabaseMock(),
}));

vi.mock("@/lib/db/queries/setup", () => ({
  getTotalUserCount: () => getTotalUserCountMock(),
  getLocalStores: () => getLocalStoresMock(),
}));

vi.mock("@/lib/db/queries/unsynced-summary", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db/queries/unsynced-summary")>()),
  getUnsyncedSummary: () => unsyncedSummaryMock(),
}));

vi.mock("@/lib/db/queries/stock-audit-drafts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db/queries/stock-audit-drafts")>()),
  hasAnyLocalStockAuditCount: () => Promise.resolve(false),
}));

vi.mock("@/lib/db/sync-engine", () => ({
  sync: (...args: unknown[]) => syncMock(...args),
}));

vi.mock("@/lib/api/client", () => ({
  apiClient: {
    consumeDemoLink: (credential: unknown) => consumeDemoLinkMock(credential),
    peekDemoLink: (credential: unknown) => peekDemoLinkMock(credential),
  },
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

async function settle() {
  await act(async () => {
    await vi.runAllTimersAsync();
  });
}

async function openLink(hash: string, path = "/start") {
  window.history.replaceState({}, "", `${path}${hash}`);
  render(<StartPage />);
  await settle();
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
    peekDemoLinkMock.mockResolvedValue({ store_id: "store-demo", store_name: "Demo Pharmacy" });
    unsyncedSummaryMock.mockResolvedValue({ sales: 0, salesTotal: 0, otherChanges: 0, currency: "NGN" });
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

    expect(consumeDemoLinkMock).toHaveBeenCalledWith({ key: "abc+key" });
    expect(window.location.hash).toBe("");
    expect(linkWithTokenMock).toHaveBeenCalledWith("1|owner-token");
    expect(getStoredActiveStoreId()).toBe("store-demo");
    expect(syncMock).toHaveBeenCalledWith(true, true, expect.any(Function));
    expect(loginMock).toHaveBeenCalledWith("demo-owner@example.com");
    expect(routerReplaceMock).toHaveBeenCalledWith("/dashboard");
  });

  it("re-opening the link on a browser that already holds the same store signs straight in without asking", async () => {
    getLocalStoresMock.mockResolvedValue([{ id: "store-demo", name: "Demo Pharmacy" }]);

    await openLink("#key=abc");

    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(clearDatabaseMock).not.toHaveBeenCalled();
    expect(routerReplaceMock).toHaveBeenCalledWith("/dashboard");
  });

  it("signs straight in when the link's store is any one of the branches already on this browser", async () => {
    getLocalStoresMock.mockResolvedValue([
      { id: "branch-a", name: "Branch A" },
      { id: "store-demo", name: "Demo Pharmacy" },
    ]);

    await openLink("#key=abc");

    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(clearDatabaseMock).not.toHaveBeenCalled();
    expect(routerReplaceMock).toHaveBeenCalledWith("/dashboard");
  });

  it("signs a fresh browser in without asking", async () => {
    await openLink("#key=abc");

    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(peekDemoLinkMock).toHaveBeenCalledWith({ key: "abc" });
    expect(consumeDemoLinkMock).toHaveBeenCalledWith({ key: "abc" });
  });

  it("shows a friendly error for a link the server no longer accepts", async () => {
    peekDemoLinkMock.mockRejectedValue(new Error("This link is no longer valid or has already been used."));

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

  it("asks before replacing another store, naming both stores and the unsynced changes, without using the key", async () => {
    getLocalStoresMock.mockResolvedValue([{ id: "old-store", name: "Old Pharmacy" }]);
    unsyncedSummaryMock.mockResolvedValue({ sales: 0, salesTotal: 0, otherChanges: 3, currency: "NGN" });

    await openLink("#key=one-time");

    const dialog = screen.getByRole("alertdialog");
    expect(dialog.textContent).toContain("3 changes haven't synced");
    expect(dialog.textContent).toContain("Setting it up for Demo Pharmacy deletes them.");
    expect(consumeDemoLinkMock).not.toHaveBeenCalled();
    expect(clearDatabaseMock).not.toHaveBeenCalled();
  });

  it("clears the previous store and then signs in once the switch is confirmed", async () => {
    getLocalStoresMock.mockResolvedValue([{ id: "old-store", name: "Old Pharmacy" }]);
    await openLink("#key=one-time");

    fireEvent.click(screen.getByRole("button", { name: /wipe & sync new store/i }));
    await vi.waitFor(() => expect(consumeDemoLinkMock).toHaveBeenCalledWith({ key: "one-time" }));
    await settle();

    expect(clearDatabaseMock).toHaveBeenCalledTimes(1);
    expect(linkWithTokenMock).toHaveBeenCalledWith("1|owner-token");
    expect(routerReplaceMock).toHaveBeenCalledWith("/dashboard");
  });

  it("cancelling leaves the previous store in place and never uses the key", async () => {
    getLocalStoresMock.mockResolvedValue([{ id: "old-store", name: "Old Pharmacy" }]);
    await openLink("#key=one-time");

    fireEvent.click(screen.getByRole("button", { name: /keep current store/i }));
    await settle();

    expect(consumeDemoLinkMock).not.toHaveBeenCalled();
    expect(clearDatabaseMock).not.toHaveBeenCalled();
    expect(linkWithTokenMock).not.toHaveBeenCalled();
    expect(getStoredActiveStoreId()).toBeNull();
    expect(screen.getByText(/link was not used/i)).toBeTruthy();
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

  it.each([
    ["WhatsApp on Android", WHATSAPP_ANDROID, /Chrome on your Android phone/],
    ["Facebook on iPhone", FACEBOOK_IPHONE, /Safari on your iPhone or iPad/],
  ])("does not spend the key inside %s and points at the right browser", async (_label, ua, advice) => {
    setUserAgent(ua);

    await openLink("#key=one-time");

    expect(peekDemoLinkMock).not.toHaveBeenCalled();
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

  describe("memorable demo slug (/start/<slug>)", () => {
    it("signs a fresh browser into the slug's store using the slug, not a key", async () => {
      await openLink("", "/start/demo-pharmacy");

      expect(peekDemoLinkMock).toHaveBeenCalledWith({ slug: "demo-pharmacy" });
      expect(consumeDemoLinkMock).toHaveBeenCalledWith({ slug: "demo-pharmacy" });
      expect(linkWithTokenMock).toHaveBeenCalledWith("1|owner-token");
      expect(getStoredActiveStoreId()).toBe("store-demo");
      expect(routerReplaceMock).toHaveBeenCalledWith("/dashboard");
    });

    it("asks before replacing another store and signs in with the slug once confirmed", async () => {
      getLocalStoresMock.mockResolvedValue([{ id: "old-store", name: "Old Pharmacy" }]);
      await openLink("", "/start/demo-pharmacy");

      expect(screen.getByRole("alertdialog").textContent).toContain("Old Pharmacy");
      expect(consumeDemoLinkMock).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole("button", { name: /wipe & sync new store/i }));
      await vi.waitFor(() => expect(consumeDemoLinkMock).toHaveBeenCalledWith({ slug: "demo-pharmacy" }));
      await settle();

      expect(clearDatabaseMock).toHaveBeenCalledTimes(1);
      expect(routerReplaceMock).toHaveBeenCalledWith("/dashboard");
    });

    it("shows the invalid-link error when the server does not honour the slug", async () => {
      peekDemoLinkMock.mockRejectedValue(new Error("This link is no longer valid or has already been used."));

      await openLink("", "/start/unknown-slug");

      expect(screen.getByText(/no longer valid or has already been used\. Ask for a new one\./)).toBeTruthy();
      expect(consumeDemoLinkMock).not.toHaveBeenCalled();
      expect(linkWithTokenMock).not.toHaveBeenCalled();
    });

    it("ignores a path segment that is not a valid slug", async () => {
      await openLink("", "/start/Not%20A%20Slug");

      expect(peekDemoLinkMock).not.toHaveBeenCalled();
      expect(screen.getByText(/no longer valid or has already been used/)).toBeTruthy();
    });
  });
});
