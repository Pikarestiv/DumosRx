import { describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BillingHistory } from "@/components/settings/billing/billing-history";
import { selectVisibleDidYouKnowTips } from "@/lib/constants/did-you-know-tips";

const { getBillingHistory } = vi.hoisted(() => ({ getBillingHistory: vi.fn() }));

vi.mock("@/lib/api/client", () => ({ apiClient: { getBillingHistory } }));

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

describe("billing history rebate tip", () => {
  const gates = {} as Parameters<typeof selectVisibleDidYouKnowTips>[0]["gates"];
  const tipIds = (role: string, permissions: string[]) =>
    selectVisibleDidYouKnowTips({ user: { role, id: "u1" }, permissionGroup: { permissions, userId: "u1" }, gates }).map((tip) => tip.id);

  it("reaches the owner and staff allowed into Billing, and nobody else", () => {
    expect(tipIds("store_owner", [])).toContain("billing-history-rebates");
    expect(tipIds("cashier", ["manage_billing"])).toContain("billing-history-rebates");
    expect(tipIds("admin", ["manage_store_settings", "manage_roles_permissions"])).not.toContain("billing-history-rebates");
  });
});

describe("owner billing history rebate", () => {
  it("shows a recorded rebate under the cash paid and nothing on rows without one", async () => {
    getBillingHistory.mockResolvedValue({
      transactions: [
        { id: "t1", date: "Dec 27, 2026", desc: "Enterprise Plan", amount: "₦50,000", rebate: "₦30,000", rebate_reason: "Referral rebate", status: "Success" },
        { id: "t2", date: "Nov 2, 2026", desc: "Pro Plan", amount: "₦8,000", status: "Success" },
      ],
    });

    render(<BillingHistory />, { wrapper });

    expect(await screen.findByText("Rebate ₦30,000 (Referral rebate)")).toBeTruthy();
    expect(screen.getByText("₦50,000")).toBeTruthy();
    expect(screen.getByText("₦8,000")).toBeTruthy();
    expect(screen.getAllByText(/Rebate/)).toHaveLength(1);
  });
});
