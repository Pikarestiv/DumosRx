import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import type { ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BillingHistoryDialog } from "@/components/admin/stores/store-dialogs";
import { StorePaymentsCard } from "@/components/admin/stores/details/store-payments-card";
import { detailStore } from "./helpers/admin-store-detail";
import { checkRebate } from "@/components/admin/activate-plan-rebate-fields";
import type { AdminBillingTransaction, AdminStoreSummary } from "@/lib/types/admin";

const { mockRequest } = vi.hoisted(() => ({ mockRequest: vi.fn() }));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/api/client", () => ({ webApiClient: { request: mockRequest, getSystemConfig: vi.fn() } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

beforeAll(() => {
  Element.prototype.hasPointerCapture = Element.prototype.hasPointerCapture || (() => false);
  Element.prototype.setPointerCapture = Element.prototype.setPointerCapture || (() => {});
  Element.prototype.releasePointerCapture = Element.prototype.releasePointerCapture || (() => {});
  Element.prototype.scrollIntoView = Element.prototype.scrollIntoView || (() => {});
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
});

const store = { id: "s1", name: "Kemi Pharmacy" } as AdminStoreSummary;

const rebateRow: AdminBillingTransaction = {
  id: "txn-rebate",
  date: "Dec 27, 2026",
  desc: "Enterprise Plan",
  amount: "₦50,000",
  rebate: "₦30,000",
  rebate_reason: "Referral rebate",
  status: "Success",
  reference: "GTB-2",
  receipt_url: null,
};
const legacyRow: AdminBillingTransaction = {
  id: "txn-legacy",
  date: "Nov 2, 2026",
  desc: "Pro Plan",
  amount: "₦8,000",
  status: "Success",
  reference: "OLD-1",
  receipt_url: null,
};

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

describe("checkRebate", () => {
  it("accepts whole naira, kobo and the column maximum", () => {
    expect(checkRebate("30000", "Referral discount")).toEqual({ valid: true, amount: 30000, reason: "Referral discount", error: null });
    expect(checkRebate("12500.50", "Loyalty")).toMatchObject({ valid: true, amount: 12500.5 });
    expect(checkRebate("0.01", "Rounding")).toMatchObject({ valid: true, amount: 0.01 });
    expect(checkRebate("9999999999.99", "Boundary")).toMatchObject({ valid: true, amount: 9999999999.99 });
  });

  it("rejects sub-kobo, exponent, negative and oversized values the server would refuse", () => {
    for (const rebate of ["0.001", "0.005", "12500.505", "1e3", "-1", "abc"]) {
      expect(checkRebate(rebate, "Reason")).toMatchObject({ valid: false, error: expect.stringMatching(/at most 2 decimal places/) });
    }
    expect(checkRebate("10000000000", "Too big")).toMatchObject({ valid: false, error: expect.stringMatching(/at most ₦/) });
  });

  it("treats a reason of only non-breaking spaces or a byte-order mark as blank", () => {
    expect(checkRebate("100", " ﻿")).toEqual({ valid: false, error: "Give a reason for the rebate." });
    expect(checkRebate("", " ")).toEqual({ valid: true, error: null });
  });
});

describe("billing history rebate display", () => {
  beforeEach(() => {
    mockRequest.mockReset();
  });

  it("shows the rebate beside the cash paid in the admin billing history dialog", async () => {
    mockRequest.mockResolvedValue({ store_id: "s1", store_name: "Kemi Pharmacy", transactions: [rebateRow, legacyRow] });
    render(<BillingHistoryDialog isOpen onOpenChange={() => {}} selectedStore={store} />, { wrapper });

    expect(await screen.findByText("Paid ₦50,000 · Rebate ₦30,000 (Referral rebate)")).toBeInTheDocument();
    expect(screen.getByText("₦8,000")).toBeInTheDocument();
    expect(screen.getAllByText(/Rebate/)).toHaveLength(1);
  });

  it("shows the rebate on the store page payments card", () => {
    render(<StorePaymentsCard store={detailStore({ recent_transactions: [rebateRow, { ...legacyRow, rebate: null, rebate_reason: null }] })} />);

    expect(screen.getByText("Paid ₦50,000 · Rebate ₦30,000 (Referral rebate)")).toBeInTheDocument();
    expect(screen.getAllByText(/Rebate/)).toHaveLength(1);
  });
});
