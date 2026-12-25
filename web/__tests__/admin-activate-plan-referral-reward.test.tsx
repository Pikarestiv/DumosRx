import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ReactNode } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SharedActivatePlanDialog } from "@/components/admin/shared-activate-plan-dialog";
import { useUserPlanActions } from "@/components/admin/users/use-user-plan-actions";
import type { AdminUser } from "@/lib/types/admin";
import type { ReferralRewardPreview } from "@/lib/api/admin-hooks-referrals";

const { mockRequest } = vi.hoisted(() => ({ mockRequest: vi.fn() }));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/api/client", () => ({ webApiClient: { request: mockRequest } }));

const bola = { id: "bola", name: "Bola Ade", email: "bola@x.com" } as AdminUser;
const eligible: ReferralRewardPreview = { eligible: true, reason: null, referrer_name: "Ada Obi", reward_percentage: 10 };

function UsersActivatePlan() {
  const actions = useUserPlanActions(bola, () => {}, () => {});
  return (
    <SharedActivatePlanDialog
      open
      onOpenChange={() => {}}
      targetName={bola.name}
      target={{ kind: "users", id: bola.id }}
      onConfirm={actions.handleActivatePlan}
      isPending={actions.isActivatingPlan}
    />
  );
}

function renderDialog(preview: ReferralRewardPreview) {
  mockRequest.mockImplementation((url: string) =>
    url === "admin/users/bola/referral-reward-preview"
      ? Promise.resolve(preview)
      : Promise.resolve({ message: "Plan activated successfully" }),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return render(<UsersActivatePlan />, { wrapper });
}

const activateCall = () => mockRequest.mock.calls.find(([url]) => url === "admin/users/bola/activate-plan");

describe("manual activation can award the referrer's reward", () => {
  beforeEach(() => mockRequest.mockReset());

  it("shows the referrer and the computed reward, and sends the opt-in flag", async () => {
    const user = userEvent.setup();
    renderDialog(eligible);

    await user.type(screen.getByPlaceholderText("e.g. 8000"), "8500");
    expect(await screen.findByText(/Ada Obi gets 10% of the amount paid/)).toBeInTheDocument();
    expect(screen.getByText("₦850")).toBeInTheDocument();

    await user.click(screen.getByRole("checkbox", { name: "Award referrer's reward" }));
    await user.click(screen.getByRole("button", { name: "Activate Plan" }));

    await waitFor(() => expect(activateCall()).toBeDefined());
    expect(activateCall()?.[1]).toEqual({
      method: "POST",
      body: { plan: "pro", billing_cycle: "monthly", amount: 8500, reference: undefined, award_referral_reward: true, start: "now" },
    });
  });

  it("leaves the reward off unless the box is ticked", async () => {
    const user = userEvent.setup();
    renderDialog(eligible);

    await user.type(screen.getByPlaceholderText("e.g. 8000"), "8000");
    await screen.findByText(/Ada Obi gets 10%/);
    await user.click(screen.getByRole("button", { name: "Activate Plan" }));

    await waitFor(() => expect(activateCall()).toBeDefined());
    expect(activateCall()?.[1].body.award_referral_reward).toBe(false);
  });

  it("disables the option and says why when the account cannot earn its referrer a reward", async () => {
    renderDialog({ eligible: false, reason: "This account has no referrer.", referrer_name: null, reward_percentage: 10 });

    expect(await screen.findByText("This account has no referrer.")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Award referrer's reward" })).toBeDisabled();
  });
});
