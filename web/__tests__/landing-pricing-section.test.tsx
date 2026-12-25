import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PricingSection } from "@/components/landing/pricing-section";
import { QuestionsSection } from "@/components/landing/questions-section";
import { ClosingSection } from "@/components/landing/closing-section";

const { mockGetSystemConfig } = vi.hoisted(() => ({ mockGetSystemConfig: vi.fn() }));

vi.mock("@/lib/api/client", () => ({
  webApiClient: { getSystemConfig: mockGetSystemConfig },
}));

const renderSection = (section = <PricingSection />) => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(<QueryClientProvider client={queryClient}>{section}</QueryClientProvider>);
};

const liveConfig = (overrides: { trial_days: number; starterYearly: number }) => ({
  trial_days: overrides.trial_days,
  trial_plan: "pro",
  tiers: {
    free: { price_monthly: 0, price_yearly: 0, limits: { stores: 1, staff: 1 }, features: {} },
    starter: { price_monthly: 3000, price_yearly: overrides.starterYearly, limits: { stores: 1, staff: 3 }, features: {} },
    pro: { price_monthly: 8000, price_yearly: 80000, limits: { stores: 3, staff: 10 }, features: {} },
  },
});

const receipt = (name: string) => screen.getByRole("heading", { level: 3, name }).closest("article") as HTMLElement;

beforeEach(() => {
  mockGetSystemConfig.mockReset();
});

describe("landing pricing section", () => {
  it("shows real prices before the plans have loaded, with no spinner and no badge", () => {
    mockGetSystemConfig.mockReturnValue(new Promise(() => {}));
    renderSection();

    expect(within(receipt("Starter")).getByText("₦3,000")).toBeInTheDocument();
    expect(within(receipt("Pro")).getByText("₦8,000")).toBeInTheDocument();
    expect(within(receipt("Enterprise")).getByText("₦15,000")).toBeInTheDocument();
    expect(within(receipt("Free")).getByText("always")).toBeInTheDocument();
    expect(screen.queryByText(/most popular/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Standalone|Multi-Store|Connect|HQ/)).not.toBeInTheDocument();
  });

  it("switches every receipt and plan tab to yearly prices", () => {
    mockGetSystemConfig.mockReturnValue(new Promise(() => {}));
    renderSection();

    fireEvent.click(screen.getByRole("button", { name: "Yearly, 2 months free" }));

    expect(within(receipt("Starter")).getByText("₦30,000")).toBeInTheDocument();
    expect(within(receipt("Starter")).getByText("a year")).toBeInTheDocument();
    expect(within(screen.getByRole("group", { name: "Choose a plan" })).getByRole("button", { name: /Enterprise/ })).toHaveTextContent("₦150,000");
  });

  it("starts the phone plan tabs on Starter and moves the shown receipt with the tab", () => {
    mockGetSystemConfig.mockReturnValue(new Promise(() => {}));
    renderSection();
    const tabs = within(screen.getByRole("group", { name: "Choose a plan" }));

    expect(tabs.getByRole("button", { name: /Starter/ })).toHaveAttribute("aria-pressed", "true");
    expect(receipt("Starter")).toHaveClass("flex");
    expect(receipt("Pro")).toHaveClass("hidden");

    fireEvent.click(tabs.getByRole("button", { name: /Pro/ }));

    expect(receipt("Pro")).toHaveClass("flex");
    expect(receipt("Starter")).toHaveClass("hidden");
  });

  it("updates to the live plan config when it differs from the build-time prices", async () => {
    mockGetSystemConfig.mockResolvedValue({
      trial_days: 14,
      trial_plan: "pro",
      storefront_entitlements: { starter: { storefront_enabled: true, max_online_products: 50 } },
      tiers: {
        free: { price_monthly: 0, price_yearly: 0, limits: { stores: 1, staff: 1 }, features: {} },
        starter: { price_monthly: 4000, price_yearly: 40000, limits: { stores: 1, staff: 3, sync_interval: 180 }, features: { cloud_sync: true, store_url: true } },
        pro: { price_monthly: 8000, price_yearly: 80000, limits: { stores: 3, staff: 10, sync_interval: 15 }, features: { cloud_sync: true, store_url: true } },
        enterprise: { price_monthly: 15000, price_yearly: 150000, limits: { stores: -1, staff: -1 }, features: { cloud_sync: true, store_url: true } },
      },
    });
    renderSection();

    expect(await within(receipt("Starter")).findByText("₦4,000")).toBeInTheDocument();
    expect(within(receipt("Starter")).getByText("50 products")).toBeInTheDocument();
    expect(within(receipt("Pro")).getByText("Every 15 minutes")).toBeInTheDocument();
  });

  it("keeps the build-time prices when the plans request fails", async () => {
    mockGetSystemConfig.mockRejectedValue(new Error("offline"));
    renderSection();

    await vi.waitFor(() => expect(mockGetSystemConfig).toHaveBeenCalled());
    expect(within(receipt("Starter")).getByText("₦3,000")).toBeInTheDocument();
  });

  it("names the trial length and the yearly saving from the live plan config", async () => {
    mockGetSystemConfig.mockResolvedValue(liveConfig({ trial_days: 30, starterYearly: 33000 }));
    renderSection(
      <>
        <PricingSection />
        <QuestionsSection />
        <ClosingSection />
      </>,
    );

    expect(await screen.findByRole("button", { name: "What happens after 30 days?" })).toBeInTheDocument();
    expect(screen.getByText("30 days, no card needed.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Yearly, save up to 16%" })).toBeInTheDocument();
    expect(screen.queryByText(/14 days/)).not.toBeInTheDocument();
  });
});
