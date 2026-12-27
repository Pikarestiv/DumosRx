import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { useEffect, type ReactNode } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StoreDialogHost } from "@/components/admin/stores/store-dialog-host";
import { BillingHistoryDialog } from "@/components/admin/stores/store-dialogs";
import { StoreRecentTransactionsCard } from "@/components/admin/stores/details/store-detail-sections";
import { useStoreActions } from "@/hooks/use-store-actions";
import type { AdminPlanSchedule } from "@/lib/api/admin-hooks-plan-schedule";
import type { AdminBillingTransaction, AdminStoreSummary } from "@/lib/types/admin";
import type { AdminStoreDetail } from "@/lib/types/admin-store-detail";

const { mockRequest } = vi.hoisted(() => ({ mockRequest: vi.fn() }));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/api/client", () => ({ webApiClient: { request: mockRequest } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

beforeAll(() => {
  Element.prototype.hasPointerCapture = Element.prototype.hasPointerCapture || (() => false);
  Element.prototype.setPointerCapture = Element.prototype.setPointerCapture || (() => {});
  Element.prototype.releasePointerCapture = Element.prototype.releasePointerCapture || (() => {});
  Element.prototype.scrollIntoView = Element.prototype.scrollIntoView || (() => {});
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
});

const store = { id: "s1", name: "Kemi Pharmacy" } as AdminStoreSummary;
const trialEndingIso = "2027-01-10T14:30:00+00:00";
const onTrial: AdminPlanSchedule = {
  current: { plan: "enterprise", is_trial: true, start_date: "2027-01-03T14:30:00+00:00", end_date: trialEndingIso },
  scheduled: null,
};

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

function StoreActivatePlan() {
  const actions = useStoreActions(() => {});
  const { setSelectedStore, setIsActivatePlanDialogOpen } = actions.handlers;
  useEffect(() => {
    setSelectedStore(store);
    setIsActivatePlanDialogOpen(true);
  }, [setSelectedStore, setIsActivatePlanDialogOpen]);
  return <StoreDialogHost {...actions.dialogHost} />;
}

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function renderDialog(schedule: AdminPlanSchedule) {
  mockRequest.mockImplementation((url: string) => {
    if (url === "admin/stores/s1/plan-schedule") return Promise.resolve(schedule);
    if (url === "admin/stores/s1/referral-reward-preview")
      return Promise.resolve({ eligible: false, reason: "This account has no referrer.", referrer_name: null, reward_percentage: 10 });
    return Promise.resolve({ message: "ok" });
  });
  return render(<StoreActivatePlan />, { wrapper });
}

const activateBody = () => mockRequest.mock.calls.find(([url]) => url === "admin/stores/s1/activate-plan")?.[1].body;

describe("activate plan rebate fields", () => {
  beforeEach(() => {
    mockRequest.mockReset();
  });

  it("sends the rebate and its reason beside the cash paid", async () => {
    const user = userEvent.setup();
    renderDialog({ current: null, scheduled: null });

    await screen.findByText("No current plan, so this plan starts now.");
    await user.type(screen.getByPlaceholderText("e.g. 8000"), "50000");
    await user.type(screen.getByLabelText("Rebate (₦, optional)"), "30000");
    await user.type(screen.getByLabelText("Rebate reason"), "  Referral rebate ");
    await user.click(screen.getByRole("button", { name: "Activate Plan" }));

    await waitFor(() => expect(activateBody()).toBeDefined());
    expect(activateBody()).toEqual({
      plan: "pro",
      billing_cycle: "monthly",
      amount: 50000,
      reference: undefined,
      rebate_amount: 30000,
      rebate_reason: "Referral rebate",
      award_referral_reward: false,
      start: "now",
    });
  });

  it("carries the rebate on a plan scheduled after the current trial", async () => {
    const user = userEvent.setup();
    renderDialog(onTrial);

    await screen.findByText(/Replaces the current Enterprise trial/);
    await user.click(screen.getByRole("combobox", { name: "Start" }));
    await user.click(await screen.findByRole("option", { name: "After the current plan ends (10/01/2027 14:30)" }));
    await user.type(screen.getByPlaceholderText("e.g. 8000"), "50000");
    await user.type(screen.getByLabelText("Rebate (₦, optional)"), "30000");
    await user.type(screen.getByLabelText("Rebate reason"), "Referral rebate");
    await user.click(screen.getByRole("button", { name: "Schedule Plan" }));

    await waitFor(() => expect(activateBody()).toBeDefined());
    expect(activateBody()).toMatchObject({ start: "after_current", amount: 50000, rebate_amount: 30000, rebate_reason: "Referral rebate" });
  });

  it("requires a reason once a rebate is entered", async () => {
    const user = userEvent.setup();
    renderDialog({ current: null, scheduled: null });

    await screen.findByText("No current plan, so this plan starts now.");
    await user.type(screen.getByPlaceholderText("e.g. 8000"), "50000");
    await user.type(screen.getByLabelText("Rebate (₦, optional)"), "30000");

    expect(screen.getByText("Give a reason for the rebate.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Activate Plan" })).toBeDisabled();

    await user.type(screen.getByLabelText("Rebate reason"), "   ");
    expect(screen.getByRole("button", { name: "Activate Plan" })).toBeDisabled();

    await user.type(screen.getByLabelText("Rebate reason"), "Referral rebate");
    expect(screen.getByRole("button", { name: "Activate Plan" })).toBeEnabled();
    expect(screen.queryByText("Give a reason for the rebate.")).not.toBeInTheDocument();
  });

  it("blocks a reason with no rebate, and caps the reason at 120 characters", async () => {
    const user = userEvent.setup();
    renderDialog({ current: null, scheduled: null });

    await screen.findByText("No current plan, so this plan starts now.");
    await user.type(screen.getByPlaceholderText("e.g. 8000"), "50000");
    await user.type(screen.getByLabelText("Rebate reason"), "Referral rebate");

    expect(screen.getByText("Enter the rebate amount, or clear the reason.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Activate Plan" })).toBeDisabled();
    expect(screen.getByLabelText("Rebate reason")).toHaveAttribute("maxLength", "120");
    expect(activateBody()).toBeUndefined();
  });

  it("omits the rebate fields when no rebate is entered", async () => {
    const user = userEvent.setup();
    renderDialog({ current: null, scheduled: null });

    await screen.findByText("No current plan, so this plan starts now.");
    await user.type(screen.getByPlaceholderText("e.g. 8000"), "8000");
    await user.type(screen.getByLabelText("Rebate (₦, optional)"), "0");
    await user.click(screen.getByRole("button", { name: "Activate Plan" }));

    await waitFor(() => expect(activateBody()).toBeDefined());
    expect(activateBody().rebate_amount).toBeUndefined();
    expect(activateBody().rebate_reason).toBeUndefined();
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

  it("shows the rebate on the store details recent transactions card", () => {
    render(<StoreRecentTransactionsCard store={{ recent_transactions: [rebateRow, { ...legacyRow, rebate: null, rebate_reason: null }] } as unknown as AdminStoreDetail} />);

    expect(screen.getByText("Paid ₦50,000 · Rebate ₦30,000 (Referral rebate)")).toBeInTheDocument();
    expect(screen.getAllByText(/Rebate/)).toHaveLength(1);
  });
});
