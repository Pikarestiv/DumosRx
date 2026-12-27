import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BillingHistoryDialog } from "@/components/admin/stores/store-dialogs";
import { StoreRecentTransactionsCard } from "@/components/admin/stores/details/store-detail-sections";
import { RevenueOverview } from "@/components/admin/marketing/revenue-overview";
import type { AdminStoreSummary } from "@/lib/types/admin";
import type { AdminStoreDetail } from "@/lib/types/admin-store-detail";

const { mockRequest } = vi.hoisted(() => ({ mockRequest: vi.fn() }));

vi.mock("@/lib/api/client", () => ({ webApiClient: { request: mockRequest } }));

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const row = { desc: "Pro Plan", amount: "₦8,000", status: "Success", reference: null, receipt_url: null };
const timed = { ...row, id: "t1", date: "Dec 27, 2026", created_at: "2026-12-27T13:43:05Z" };
const sameDay = { ...row, id: "t2", date: "Dec 27, 2026", created_at: "2026-12-27T18:05:00Z" };
const legacy = { ...row, id: "t3", date: "Nov 2, 2026" };

describe("admin billing history dates (A-519)", () => {
  beforeEach(() => {
    mockRequest.mockReset();
  });

  it("shows date and time in the billing history dialog, and the legacy day from an older server", async () => {
    mockRequest.mockResolvedValue({ store_id: "s1", store_name: "Kemi Pharmacy", transactions: [timed, sameDay, legacy] });
    render(<BillingHistoryDialog isOpen onOpenChange={() => {}} selectedStore={{ id: "s1", name: "Kemi Pharmacy" } as AdminStoreSummary} />, { wrapper });

    expect(await screen.findByText("27/12/2026 13:43")).toBeInTheDocument();
    expect(screen.getByText("27/12/2026 18:05")).toBeInTheDocument();
    expect(screen.getByText("Nov 2, 2026")).toBeInTheDocument();
    expect(screen.queryByText(/Dec 27, 2026/)).toBeNull();
  });

  it("shows date and time on the store details recent transactions card", () => {
    render(<StoreRecentTransactionsCard store={{ recent_transactions: [timed, legacy] } as unknown as AdminStoreDetail} />);

    expect(screen.getByText("27/12/2026 13:43")).toBeInTheDocument();
    expect(screen.getByText("Nov 2, 2026")).toBeInTheDocument();
  });

  it("shows date and time in the revenue overview transactions", async () => {
    const revenueRow = { plan: "Pro", provider: "paystack", is_manual: false, amount: 8000, currency: "NGN", status: "Success", reference: "r", customer: "Kemi", email: null };
    mockRequest.mockResolvedValue({
      total_revenue: 16000, manual_revenue: 0, automated_revenue: 16000, by_plan_tier: {},
      transactions: {
        data: [{ ...revenueRow, id: "t1", date: "Dec 27, 2026", created_at: "2026-12-27T13:43:05Z" }, { ...revenueRow, id: "t3", date: "Nov 2, 2026" }],
        meta: { current_page: 1, last_page: 1, total: 2, per_page: 50 },
      },
    });
    render(<RevenueOverview />, { wrapper });

    expect(await screen.findByText("27/12/2026 13:43")).toBeInTheDocument();
    expect(screen.getByText("Nov 2, 2026")).toBeInTheDocument();
  });
});
