import { describe, it, expect, vi } from "vitest";
import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { Download } from "lucide-react";

const { routerPush, onAction } = vi.hoisted(() => ({ routerPush: vi.fn(), onAction: vi.fn() }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: routerPush }),
}));

vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({ storeProfile: null }),
}));

vi.mock("@/lib/hooks/use-action-center-alerts", () => ({
  useActionCenterAlerts: () => [
    {
      id: "get-the-app",
      title: "Install the App",
      description: "Add DumosRx to this device for faster access.",
      icon: Download,
      priority: "info",
      actionLabel: "Install",
      onAction,
      secondaryAction: { label: "Desktop download", route: "/settings/system" },
    },
  ],
}));

describe("ActionCenterCard secondary action", () => {
  it("opens the desktop download without also firing the install prompt", async () => {
    const { DashboardActionCenter } = await import("@/components/dashboard/dashboard-action-center");
    render(<DashboardActionCenter expiringCount={0} lowStockCount={0} missingExpiryCount={0} oversoldCount={0} />);

    fireEvent.click(screen.getByRole("button", { name: "Desktop download" }));
    expect(routerPush).toHaveBeenCalledWith("/settings/system");
    expect(onAction).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText("Install the App"));
    expect(onAction).toHaveBeenCalledTimes(1);
  });
});
