import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { StorePaymentsCard } from "@/components/admin/stores/details/store-payments-card";
import { StoreActivityTab } from "@/components/admin/stores/details/store-activity-tab";
import type { AdminBillingTransaction } from "@/lib/types/admin";
import { detailStore } from "./helpers/admin-store-detail";
import { asAdmin, request } from "./helpers/admin-stores";
import { renderWithClient } from "./helpers/admin-sync-devices";

const txn = (over: Partial<AdminBillingTransaction> = {}): AdminBillingTransaction => ({
  id: "txn-1",
  date: "Dec 17, 2026",
  created_at: "2026-12-17T09:30:00Z",
  desc: "Pro Plan",
  amount: "₦8,000",
  status: "Success",
  reference: "ref-1",
  receipt_url: null,
  billing_cycle: "monthly",
  payment_method: "transfer",
  period_end: "2027-01-17",
  ...over,
});

const paying = (transactions: AdminBillingTransaction[]) =>
  detailStore({
    recent_transactions: transactions,
    billing_summary: { paid_by_currency: { NGN: 24000 }, payments_count: 3 },
  });

const row = (title: string) => screen.getByText(title).closest("li") as HTMLElement;

describe("Payments to DumosRx card", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-25T10:00:00Z"));
  });

  afterEach(() => vi.useRealTimers());

  it("renders nothing when the server leaves out recent_transactions for anyone below super admin", () => {
    const { container } = render(<StorePaymentsCard store={detailStore({ recent_transactions: undefined })} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("words each payment as plan and cycle, when it was paid, how, and the day it pays to", () => {
    render(<StorePaymentsCard store={paying([txn()])} />);

    expect(screen.getByRole("heading", { name: "Payments to DumosRx" })).toBeInTheDocument();
    expect(within(row("Pro, one month")).getByText("17/12/2026 09:30, by transfer. To 17/01/2027.")).toBeInTheDocument();
    expect(within(row("Pro, one month")).getByText("₦8,000")).toBeInTheDocument();
  });

  it("leaves out each part an older server does not send, reading the paid day from its date string", () => {
    render(
      <StorePaymentsCard
        store={paying([
          txn({ id: "a", created_at: undefined, billing_cycle: null, payment_method: null, period_end: null }),
          txn({ id: "b", created_at: undefined, date: "Jan 5, 2027", desc: "Starter Plan", billing_cycle: "yearly", payment_method: "card_pos", period_end: undefined }),
          txn({ id: "c", desc: "Subscription Plan", billing_cycle: undefined, payment_method: "other", period_end: "2027-02-01", created_at: "garbage", date: "garbage" }),
        ])}
      />,
    );

    expect(within(row("Pro")).getByText("17/12/2026.")).toBeInTheDocument();
    expect(within(row("Starter, one year")).getByText("05/01/2027, by card (POS).")).toBeInTheDocument();
    expect(within(row("Subscription")).getByText("garbage. To 01/02/2027.")).toBeInTheDocument();
  });

  it("keeps a status word on a payment that did not go through", () => {
    render(<StorePaymentsCard store={paying([txn({ status: "Failed" })])} />);

    expect(within(row("Pro, one month")).getByText("Failed")).toBeInTheDocument();
  });

  it("closes with what the owner has paid so far and where their plan stands", () => {
    render(<StorePaymentsCard store={paying([txn()])} />);

    expect(screen.getByText("Paid DumosRx ₦24,000 so far, in 3 payments.")).toBeInTheDocument();
    expect(screen.getByText("Paid to 17/01/2027, 23 days from now.")).toBeInTheDocument();
  });

  it("says when the owner has paid nothing yet", () => {
    render(<StorePaymentsCard store={detailStore({ recent_transactions: [], billing_summary: undefined })} />);

    expect(screen.getByText("No payments to DumosRx yet.")).toBeInTheDocument();
    expect(screen.queryByText(/Paid DumosRx/)).not.toBeInTheDocument();
  });
});

describe("Store Activity tab", () => {
  beforeEach(() => {
    request.mockReset();
    request.mockImplementation((url) =>
      url === "admin/stores/st-1/activity"
        ? Promise.resolve({ time_zone: "Africa/Lagos", store_today: "2026-12-24", currency: "NGN", days: [], next_cursor: null } as never)
        : Promise.reject({ response: { status: 404 } }),
    );
    asAdmin("super_admin");
  });

  it("puts the Activity card first and the Payments card after it, without the old Open Activity Log button", async () => {
    renderWithClient(<StoreActivityTab store={paying([txn()])} />);

    const headings = await screen.findAllByRole("heading", { level: 2 });
    expect(headings.map((heading) => heading.textContent)).toEqual(["Activity", "Payments to DumosRx"]);
    expect(screen.queryByRole("button", { name: /Open Activity Log/ })).not.toBeInTheDocument();
    expect(await screen.findByText("Nothing recorded yet.")).toBeInTheDocument();
  });

  it("shows only the Activity card when the payload carries no payments", async () => {
    renderWithClient(<StoreActivityTab store={detailStore({ recent_transactions: undefined })} />);

    expect((await screen.findAllByRole("heading", { level: 2 })).map((heading) => heading.textContent)).toEqual(["Activity"]);
  });
});
