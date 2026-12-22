import { describe, it, expect, vi, beforeEach } from "vitest";
import { useTimeFormatPreference } from "@/lib/store/use-time-format-preference";
import type { ReactNode } from "react";
import { render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ReferralTab } from "@/components/settings/billing/referral-tab";
import type { ReferralStats } from "@/lib/types/subscription-plans";

const { getReferralStats } = vi.hoisted(() => ({ getReferralStats: vi.fn() }));

vi.mock("@/lib/api/client", () => ({ apiClient: { getReferralStats } }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const stats: ReferralStats = {
  referral_code: "BOLA1",
  referral_credits: 1050.5,
  referred_by: { name: "Ada Obi", store_name: "Ada Pharmacy" },
  referrals_total: 3,
  referrals: [
    { id: "r1", name: "Chidi Eze", store_name: "Chidi Store", created_at: "2026-11-01T09:30:00Z", status: "active", plan_status: "paid", reward_earned: 1050.5 },
    { id: "r2", name: "Dayo Bello", store_name: "Dayo Store", created_at: "2026-11-02T09:30:00Z", status: "active", plan_status: "trial", reward_earned: 0 },
    { id: "r3", name: "Efe Okon", store_name: "N/A", created_at: "2026-11-03T09:30:00Z", status: "pending", plan_status: "none", reward_earned: 0 },
  ],
  transactions: [
    { id: "t1", type: "earned", amount: "800.00", description: "Referral reward from Chidi Eze subscribing to pro", created_at: "2026-11-05T14:05:00Z", referred_user_id: "r1", referred_user_name: "Chidi Eze" },
    { id: "t2", type: "admin_adjustment", amount: "250.50", description: "[Admin Adjustment] Bank transfer (ref: GTB-1)", created_at: "2026-11-06T08:00:00Z", referred_user_id: "r1", referred_user_name: "Chidi Eze" },
    { id: "t3", type: "spent", amount: "100.00", description: "Applied credits", created_at: "2026-11-07T08:00:00Z", referred_user_id: null, referred_user_name: null },
  ],
};

function renderTab(payload: ReferralStats) {
  getReferralStats.mockResolvedValue(payload);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return render(<ReferralTab />, { wrapper });
}

const rowFor = (text: string) => screen.getByText(text).closest("tr") as HTMLElement;

describe("ReferralTab upline, plan status and reward attribution", () => {
  beforeEach(() => {
    getReferralStats.mockReset();
    useTimeFormatPreference.getState().setTimeFormat("24h");
  });

  it("names who referred this account", async () => {
    renderTab(stats);

    expect(await screen.findByText("Referred by")).toBeTruthy();
    expect(screen.getByText("Ada Obi (Ada Pharmacy)")).toBeTruthy();
  });

  it("hides the referred-by line when nobody referred this account", async () => {
    renderTab({ ...stats, referred_by: null });

    await screen.findByText("Chidi Store");
    expect(screen.queryByText("Referred by")).toBeNull();
  });

  it("shows each referral's plan status and the reward earned from them", async () => {
    renderTab(stats);
    await screen.findByText("Chidi Store");

    expect(within(rowFor("Chidi Store")).getByText("Paid")).toBeTruthy();
    expect(within(rowFor("Chidi Store")).getByText("₦1,050.5")).toBeTruthy();
    expect(within(rowFor("Dayo Store")).getByText("On trial")).toBeTruthy();
    expect(within(rowFor("Dayo Store")).getByText("₦0")).toBeTruthy();
    expect(within(rowFor("Efe Okon")).getByText("Not subscribed")).toBeTruthy();
  });

  it("says how many referrals are not listed when the list is capped", async () => {
    renderTab({ ...stats, referrals_total: 53 });

    expect(await screen.findByText("Showing the newest 3 of 53 referrals.")).toBeTruthy();
  });

  it("shows who each ledger row came from and signs admin adjustments as credits", async () => {
    renderTab(stats);
    await screen.findByText("Applied credits");

    const adjustment = rowFor("[Admin Adjustment] Bank transfer (ref: GTB-1)");
    expect(within(adjustment).getByText("+₦250.5")).toBeTruthy();
    expect(within(adjustment).getByText("From Chidi Eze")).toBeTruthy();
    expect(within(adjustment).getByText("06/11/2026 09:00")).toBeTruthy();

    const spent = rowFor("Applied credits");
    expect(within(spent).getByText("-₦100")).toBeTruthy();
    expect(within(spent).queryByText(/^From /)).toBeNull();
  });

  it("still renders against an older server that sends none of the new fields", async () => {
    renderTab({
      referral_code: "BOLA1",
      referral_credits: 0,
      referrals: [{ id: "r1", name: "Chidi Eze", store_name: "Chidi Store", created_at: "2026-11-01T09:30:00Z", status: "active" }],
      transactions: [{ id: "t1", type: "earned", amount: "800.00", description: "Referral reward", created_at: "2026-11-05T14:05:00Z" }],
    });

    await screen.findByText("Chidi Store");
    expect(screen.queryByText("Referred by")).toBeNull();
    expect(within(rowFor("Chidi Store")).getByText("Subscribed")).toBeTruthy();
    expect(within(rowFor("Referral reward")).getByText("+₦800")).toBeTruthy();
  });
});
