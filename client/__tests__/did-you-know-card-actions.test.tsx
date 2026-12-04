import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, cleanup, act } from "@testing-library/react";
import { DID_YOU_KNOW_TIPS } from "@/lib/constants/did-you-know-tips";
import { useAssistantPanel } from "@/lib/store/use-assistant-panel";

const pushMock = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock }),
}));

const auth = vi.hoisted(() => ({ user: { id: "u-owner", role: "store_owner" }, permissionGroup: null }));
vi.mock("@/lib/context/auth-context", () => ({
  useAuth: () => auth,
}));

const store = vi.hoisted(() => ({ tier: "pro" }));
vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({
    storeType: "pharmacy",
    storeProfile: { id: "s1", store_type: "pharmacy", subscription_tier: store.tier },
  }),
}));

vi.mock("@/lib/store/system-config-store", () => ({
  useSystemConfigStore: () => ({ subscriptionPlans: null }),
}));

import { DidYouKnowCard } from "@/components/dashboard/did-you-know-card";

function showTip(title: string) {
  render(<DidYouKnowCard />);
  for (let i = 0; i < DID_YOU_KNOW_TIPS.length; i += 1) {
    if (screen.getByRole("heading", { level: 2 }).textContent === title) return;
    fireEvent.click(screen.getByRole("button", { name: "Next feature tip" }));
  }
  throw new Error(`Tip "${title}" never showed`);
}

function tipById(id: string) {
  const tip = DID_YOU_KNOW_TIPS.find((candidate) => candidate.id === id);
  if (!tip) throw new Error(`No tip ${id}`);
  return tip;
}

const assistantTip = tipById("offline-ai-assistant");
const hrefTip = tipById("custom-receipts-a4");

describe("Did you know card actions", () => {
  beforeEach(() => {
    cleanup();
    sessionStorage.clear();
    pushMock.mockClear();
    store.tier = "pro";
    act(() => useAssistantPanel.getState().close());
  });

  it("opens the in-app assistant from the assistant tip's button", () => {
    showTip(assistantTip.title);

    fireEvent.click(screen.getByRole("button", { name: /Ask the Assistant/ }));

    expect(useAssistantPanel.getState().isOpen).toBe(true);
    expect(pushMock).not.toHaveBeenCalled();
  });

  it("still routes a tip that links to a page", () => {
    showTip(hrefTip.title);

    fireEvent.click(screen.getByRole("button", { name: new RegExp(hrefTip.actionLabel ?? "Explore feature") }));

    expect(pushMock).toHaveBeenCalledWith(hrefTip.href);
  });

  it("offers only the upgrade link on a plan that does not include the assistant", () => {
    store.tier = "starter";
    showTip(assistantTip.title);

    expect(screen.queryByRole("button", { name: /Ask the Assistant/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /View upgrade plans/ }));
    expect(pushMock).toHaveBeenCalledWith("/settings/billing");
    expect(useAssistantPanel.getState().isOpen).toBe(false);
  });

  // jsdom cannot measure layout; this pins the class that overrides the sm size's icon padding (has-[>svg]:px-2.5).
  it("zeroes the icon padding on the action and upgrade links so they line up with the description", () => {
    showTip(assistantTip.title);
    expect(screen.getByRole("button", { name: /Ask the Assistant/ }).className).toContain("has-[>svg]:px-0");

    cleanup();
    store.tier = "starter";
    showTip(assistantTip.title);
    expect(screen.getByRole("button", { name: /View upgrade plans/ }).className).toContain("has-[>svg]:px-0");
  });

  it("never gives a tip both a page link and an in-app action", () => {
    const both = DID_YOU_KNOW_TIPS.filter((tip) => tip.href && tip.action).map((tip) => tip.id);
    expect(both).toEqual([]);
  });
});
