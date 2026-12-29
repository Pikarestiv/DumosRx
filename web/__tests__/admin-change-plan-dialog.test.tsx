import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { webApiClient } from "@/lib/api/client";
import type { SubscriptionConfig } from "@/lib/types/admin";
import { asAdmin, renderStores, request, resetStores, state, storeRow, tableMenuTrigger } from "./helpers/admin-stores";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }));
vi.mock("next/navigation", async () => (await import("./helpers/nav-mock")).navigationMock());

const presets = ["a", "b", "c", "d", "e", "f"];
const tier = (price_monthly: number, price_yearly: number) => ({ price_monthly, price_yearly, active: true }) as never;
const plansConfig = {
  tiers: { free: tier(0, 0), starter: tier(3000, 30000), pro: tier(9000, 90000), enterprise: tier(15000, 150000) },
  storefront_entitlements: {
    starter: { storefront_enabled: true, max_online_products: 50, allowed_presets: ["a"] },
    pro: { storefront_enabled: true, max_online_products: 300, allowed_presets: ["a", "b", "c"] },
    enterprise: { storefront_enabled: true, max_online_products: null, allowed_presets: presets, checkout_paystack: true },
  },
} as unknown as SubscriptionConfig;

const getSystemConfig = vi.spyOn(webApiClient, "getSystemConfig");
const posted: Array<[string, unknown]> = [];
const detail = { paid_to: "2027-01-17T10:00:00+00:00" as string | null, scheduled: null as { plan: string; start_date: string; end_date: string } | null };

function wirePlanEndpoints() {
  const list = request.getMockImplementation();
  request.mockImplementation(((url: string, options?: unknown) => {
    if (url.endsWith("/activate-plan") || url.endsWith("/grant-trial")) {
      posted.push([url, options]);
      return new Promise((resolve) => setTimeout(() => resolve({ message: "ok" }), 0));
    }
    if (url === "admin/stores/st-1") {
      const row = state.rows[0];
      return Promise.resolve({ id: row.id, plan_summary: { ...row.subscription, paid_to: detail.paid_to }, subscription: detail.scheduled ? { scheduled: detail.scheduled } : null });
    }
    if (url.endsWith("/referral-reward-preview")) {
      return Promise.resolve({ eligible: true, reason: null, referrer_name: "Ada Obi", reward_percentage: 10 });
    }
    return list ? list(url, options as never) : Promise.reject({ response: { status: 404 } });
  }) as never);
}

async function openChangePlan(user: ReturnType<typeof userEvent.setup>) {
  const trigger = await tableMenuTrigger();
  await user.click(trigger);
  await user.click(await screen.findByRole("menuitem", { name: "Change plan" }));
  const dialog = await screen.findByRole("dialog", { name: "Change plan" });
  await within(dialog).findByText("₦3,000");
  return dialog;
}

const confirmButton = (dialog: HTMLElement) =>
  within(dialog).getAllByRole("button").find((b) => /^(Record|Start) /.test(b.textContent ?? "")) as HTMLButtonElement;

describe("Change plan", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-24T12:00:00Z"));
    Element.prototype.hasPointerCapture = Element.prototype.hasPointerCapture || (() => false);
    Element.prototype.scrollIntoView = Element.prototype.scrollIntoView || (() => {});
    posted.length = 0;
    detail.paid_to = "2027-01-17T10:00:00+00:00";
    detail.scheduled = null;
    resetStores();
    state.rows = [storeRow({ owner_store_count: 2 })];
    getSystemConfig.mockReset();
    getSystemConfig.mockResolvedValue(plansConfig);
    wirePlanEndpoints();
  });

  afterEach(() => vi.useRealTimers());

  it("replaces Grant Trial and Activate Paid Plan with one item, shown only with grant_trials", async () => {
    const user = userEvent.setup();
    asAdmin("agent", ["grant_trials"]);
    const { unmount } = renderStores();
    const trigger = await tableMenuTrigger();
    await user.click(trigger);

    expect(await screen.findByRole("menuitem", { name: "Change plan" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Grant Trial" })).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Activate Paid Plan" })).not.toBeInTheDocument();
    unmount();

    asAdmin("agent", ["impersonate_store"]);
    renderStores();
    const again = await tableMenuTrigger();
    await user.click(again);
    await screen.findByRole("menuitem", { name: "Help them sign in" });
    expect(screen.queryByRole("menuitem", { name: "Change plan" })).not.toBeInTheDocument();
  });

  it("reads prices and blurbs from the plan settings and extends a paid plan from its paid-to date", async () => {
    const user = userEvent.setup();
    renderStores();
    const dialog = await openChangePlan(user);

    expect(within(dialog).getByText("Zobia Pharmacy is on Pro, paid to 17/01/2027.")).toBeInTheDocument();
    expect(within(dialog).getByText("50 products online")).toBeInTheDocument();
    expect(within(dialog).getByText("₦90,000 a year")).toBeInTheDocument();
    expect(within(dialog).getByText("What they have now")).toBeInTheDocument();
    expect(within(dialog).getByText("Every storefront style and card checkout")).toBeInTheDocument();
    expect(within(dialog).getByRole("radio", { name: /Pro/ })).toBeChecked();
    expect(within(dialog).getByLabelText("Starts")).toHaveValue("24/12/2026");
    expect(within(dialog).getByLabelText("Starts")).toHaveAttribute("readonly");
    expect(within(dialog).getByText("Pro will run to 17/02/2027. The time they already paid for is kept.")).toBeInTheDocument();
    expect(within(dialog).getByText(/applies to all 2 of Ifeanyi Zobia's stores/)).toBeInTheDocument();
    expect(confirmButton(dialog)).toHaveTextContent("Record ₦9,000 and extend");
  });

  it("updates the end date and the button as the plan and duration change", async () => {
    const user = userEvent.setup();
    renderStores();
    const dialog = await openChangePlan(user);

    await user.click(within(dialog).getByRole("radio", { name: /Enterprise/ }));
    await user.click(within(dialog).getByRole("radio", { name: "One year" }));

    expect(within(dialog).getByText("Enterprise starts today and runs to 17/01/2028. The days left on Pro carry over.")).toBeInTheDocument();
    expect(within(dialog).getByLabelText("Starts")).toHaveValue("24/12/2026");
    expect(confirmButton(dialog)).toHaveTextContent("Record ₦150,000 and start Enterprise");
  });

  it("previews the end from the paid-to date the server will extend from, not the row's", async () => {
    const user = userEvent.setup();
    detail.paid_to = "2027-03-01T09:00:00+00:00";
    renderStores();
    const dialog = await openChangePlan(user);

    expect(await within(dialog).findByText("Pro will run to 01/04/2027. The time they already paid for is kept.")).toBeInTheDocument();
  });

  it("records how they paid and the reference, and a double click records once", async () => {
    const user = userEvent.setup();
    renderStores();
    const dialog = await openChangePlan(user);

    await user.click(within(dialog).getByRole("combobox", { name: "How they paid" }));
    await user.click(await screen.findByRole("option", { name: "Cash" }));
    await user.type(within(dialog).getByLabelText("Payment reference"), "GTB-1");
    await user.dblClick(confirmButton(dialog));

    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Change plan" })).not.toBeInTheDocument());
    expect(posted).toEqual([
      [
        "admin/stores/st-1/activate-plan",
        {
          method: "POST",
          body: { plan: "pro", billing_cycle: "monthly", amount: 9000, reference: "GTB-1", award_referral_reward: false, payment_method: "cash", start: "now" },
        },
      ],
    ]);
  });

  it("queues the plan after the current one with a rebate, and refuses a rebate with no reason", async () => {
    const user = userEvent.setup();
    renderStores();
    const dialog = await openChangePlan(user);

    await user.click(within(dialog).getByLabelText("Start when the current plan ends"));
    expect(within(dialog).getByLabelText("Starts")).toHaveValue("17/01/2027");
    expect(within(dialog).getByText("Their current plan keeps running to 17/01/2027, then Pro runs to 17/02/2027.")).toBeInTheDocument();

    await user.type(within(dialog).getByLabelText("Rebate (₦, optional)"), "1500");
    expect(confirmButton(dialog)).toBeDisabled();
    await user.type(within(dialog).getByLabelText("Rebate reason"), "Loyalty discount");
    expect(confirmButton(dialog)).toHaveTextContent("Record ₦9,000 and schedule Pro");
    await user.click(confirmButton(dialog));

    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0][1]).toEqual({
      method: "POST",
      body: {
        plan: "pro", billing_cycle: "monthly", amount: 9000, reference: undefined, award_referral_reward: false, payment_method: "transfer",
        start: "after_current", rebate_amount: 1500, rebate_reason: "Loyalty discount",
      },
    });
  });

  it("asks a non-naira store for the amount and records it in the store's currency", async () => {
    const user = userEvent.setup();
    state.rows = [storeRow({ currency: "XAF", owner_store_count: 1 })];
    renderStores();
    const dialog = await openChangePlan(user);

    expect(confirmButton(dialog)).toBeDisabled();
    expect(within(dialog).queryByText(/applies to all/)).not.toBeInTheDocument();
    expect(within(dialog).getByText(/still works out the referrer's reward as if this amount were naira/)).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText("Amount paid (FCFA)"), "0");
    expect(confirmButton(dialog)).toBeDisabled();
    await user.clear(within(dialog).getByLabelText("Amount paid (FCFA)"));
    await user.type(within(dialog).getByLabelText("Amount paid (FCFA)"), "25000");
    expect(confirmButton(dialog)).toHaveTextContent("Record XAF 25,000 and extend");
    await user.click(confirmButton(dialog));

    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0][1]).toMatchObject({ body: { amount: 25000, payment_method: "transfer" } });
  });

  it("starts a free trial through grant-trial for a store with no paid time", async () => {
    const user = userEvent.setup();
    state.rows = [storeRow({ subscription: { name: "free", state: "none", is_trial: false, ends_at: null, overdue_days: null } })];
    detail.paid_to = null;
    renderStores();
    const dialog = await openChangePlan(user);

    expect(within(dialog).getByText("Zobia Pharmacy has no plan.")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("radio", { name: "Free trial" }));
    expect(within(dialog).queryByLabelText("How they paid")).not.toBeInTheDocument();
    expect(within(dialog).getByText("The Pro trial will run to 07/01/2027.")).toBeInTheDocument();
    await user.click(confirmButton(dialog));

    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toEqual(["admin/stores/st-1/grant-trial", { method: "POST", body: { plan: "pro", duration: "14 days", end_date: undefined } }]);
  });

  it("will not offer a trial that would cut short time already paid for", async () => {
    const user = userEvent.setup();
    renderStores();
    const dialog = await openChangePlan(user);

    await user.click(within(dialog).getByRole("radio", { name: "Free trial" }));

    expect(within(dialog).getByText("They have paid to 17/01/2027, so a trial that ends sooner would cut that short.")).toBeInTheDocument();
    expect(confirmButton(dialog)).toBeDisabled();
  });

  it("offers the referral reward to a super admin only", async () => {
    const user = userEvent.setup();
    renderStores();
    const dialog = await openChangePlan(user);
    expect(await within(dialog).findByRole("checkbox", { name: "Award referrer's reward" })).toBeInTheDocument();
    await user.keyboard("{Escape}");

    asAdmin("platform_admin", ["grant_trials"]);
    const second = await openChangePlan(user);
    expect(within(second).queryByRole("checkbox", { name: "Award referrer's reward" })).not.toBeInTheDocument();
  });
  it("tells the admin the owner sees the rebate reason and blocks a rebate the server would refuse", async () => {
    const user = userEvent.setup();
    renderStores();
    const dialog = await openChangePlan(user);
    const rebate = within(dialog).getByLabelText("Rebate (₦, optional)");
    const reason = within(dialog).getByLabelText("Rebate reason");

    expect(reason).toHaveAccessibleDescription("The store owner sees this reason in their Billing history.");
    expect(reason).toHaveAttribute("maxLength", "120");
    await user.type(reason, "Referral discount");
    expect(within(dialog).getByText("Enter the rebate amount, or clear the reason.")).toBeInTheDocument();
    expect(confirmButton(dialog)).toBeDisabled();

    await user.type(rebate, "10000000000");
    expect(confirmButton(dialog)).toBeDisabled();
    await user.clear(rebate);
    await user.type(rebate, "0.001");
    expect(confirmButton(dialog)).toBeDisabled();
    expect(posted).toHaveLength(0);
  });

  it("leaves a zero rebate off the request", async () => {
    const user = userEvent.setup();
    renderStores();
    const dialog = await openChangePlan(user);

    await user.type(within(dialog).getByLabelText("Rebate (₦, optional)"), "0");
    await user.click(confirmButton(dialog));

    await waitFor(() => expect(posted).toHaveLength(1));
    const body = (posted[0][1] as { body: Record<string, unknown> }).body;
    expect(body.rebate_amount).toBeUndefined();
    expect(body.rebate_reason).toBeUndefined();
  });

  it("names the referrer's reward, sends it only when ticked, and says why an account can't earn one", async () => {
    const user = userEvent.setup();
    renderStores();
    const dialog = await openChangePlan(user);

    expect(await within(dialog).findByText(/Ada Obi gets 10% of the amount paid/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("checkbox", { name: "Award referrer's reward" }));
    await user.click(confirmButton(dialog));
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0][1]).toMatchObject({ body: { award_referral_reward: true } });
  });

  it("disables the referrer's reward with the server's reason when the account has none", async () => {
    const user = userEvent.setup();
    const base = request.getMockImplementation();
    request.mockImplementation(((url: string, options?: unknown) =>
      url.endsWith("/referral-reward-preview")
        ? Promise.resolve({ eligible: false, reason: "This account has no referrer.", referrer_name: null, reward_percentage: 10 })
        : base?.(url, options as never)) as never);
    renderStores();
    const dialog = await openChangePlan(user);

    expect(await within(dialog).findByText("This account has no referrer.")).toBeInTheDocument();
    expect(within(dialog).getByRole("checkbox", { name: "Award referrer's reward" })).toBeDisabled();
  });

  it("will not offer to queue behind a plan that is already queued, and says why", async () => {
    const user = userEvent.setup();
    detail.scheduled = { plan: "enterprise", start_date: "2027-01-17T10:00:00+00:00", end_date: "2027-02-17T10:00:00+00:00" };
    renderStores();
    const dialog = await openChangePlan(user);

    const queue = await within(dialog).findByRole("checkbox", { name: "Start when the current plan ends" });
    await waitFor(() => expect(queue).toBeDisabled());
    expect(queue).toHaveAccessibleDescription("Enterprise is already queued from 17/01/2027. Only one plan can wait at a time.");
    await user.click(confirmButton(dialog));
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0][1]).toMatchObject({ body: { start: "now" } });
  });
});
