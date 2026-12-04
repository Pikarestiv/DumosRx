import { describe, it, expect, vi } from "vitest";
import React from "react";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { Settings } from "lucide-react";
import { buildGetTheAppAlert } from "@/lib/hooks/get-the-app-alert";

const { onInstall } = vi.hoisted(() => ({ onInstall: vi.fn(() => Promise.resolve()) }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({ storeProfile: null }),
}));

vi.mock("@/lib/hooks/use-action-center-alerts", () => ({
  useActionCenterAlerts: () => [
    buildGetTheAppAlert(true, onInstall),
    {
      id: "profile-incomplete",
      title: "Profile 80% Complete",
      description: "Ensure professional receipts.",
      icon: Settings,
      priority: "info",
      actionLabel: "Complete Now",
      actionRoute: "/settings/store",
    },
  ],
}));

function cardOf(title: string) {
  return screen.getByText(title).closest("[data-slot='card']") as HTMLElement;
}

function classTree(element: Element): string[] {
  return [element.className, ...Array.from(element.children).flatMap((child) => (child.tagName === "svg" ? [] : classTree(child)))];
}

describe("Install the App action card layout", () => {
  // jsdom cannot measure layout, so this pins the markup and classes the padding comes from, not pixel heights.
  it("renders the same element and class tree as a sibling card, with no extra link inside", async () => {
    const { DashboardActionCenter } = await import("@/components/dashboard/dashboard-action-center");
    render(<DashboardActionCenter expiringCount={0} lowStockCount={0} missingExpiryCount={0} oversoldCount={0} />);

    const install = cardOf("Install the App");
    const sibling = cardOf("Profile 80% Complete");

    expect(classTree(install)).toEqual(classTree(sibling));
    expect(within(install).queryByRole("button")).toBeNull();
    expect(within(install).queryByText(/desktop download/i)).toBeNull();

    fireEvent.click(install);
    expect(onInstall).toHaveBeenCalledTimes(1);
  });
});
