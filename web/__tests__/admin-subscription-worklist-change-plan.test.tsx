import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { toast } from "sonner";
import { WorklistPanel } from "@/components/admin/subscriptions/worklist-panel";
import { webApiClient } from "@/lib/api/client";
import { useAdminAuthStore } from "@/lib/store/use-admin-auth-store";
import type { SubscriptionConfig } from "@/lib/types/admin";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }));
vi.mock("next/navigation", async () => (await import("./helpers/nav-mock")).navigationMock());

const request = vi.spyOn(webApiClient, "request");
const getSystemConfig = vi.spyOn(webApiClient, "getSystemConfig");
const tier = (price_monthly: number, price_yearly: number) => ({ price_monthly, price_yearly, active: true }) as never;
const config = { tiers: { free: tier(0, 0), starter: tier(3000, 30000), pro: tier(9000, 90000), enterprise: tier(15000, 150000) } } as unknown as SubscriptionConfig;

const worklistRow = { user_id: "u1", owner_name: "Ada Okonkwo", email: "ada@example.com", store_id: "s1", store_name: "Ikeja", plan: "pro", is_trial: false, end_date: "2027-01-10" };
const storeDetail = {
  id: "s1",
  name: "Ikeja",
  currency: "NGN",
  status: "Active",
  owner: { id: "u1", name: "Ada Okonkwo", email: "ada@example.com", phone: null },
  plan_summary: { name: "pro", state: "active", is_trial: false, ends_at: "2027-01-10T10:00:00+00:00", paid_to: "2027-01-10T10:00:00+00:00" },
  subscription: { plan: "pro" },
};

const activateCalls = () => request.mock.calls.filter((call) => String(call[0]).endsWith("/activate-plan"));

function wire(activate: () => Promise<unknown>, store: () => Promise<unknown> = () => Promise.resolve(storeDetail)) {
  request.mockImplementation(((url: string) => {
    if (url.startsWith("admin/subscriptions/expiring")) return Promise.resolve({ data: [worklistRow], meta: { current_page: 1, last_page: 1, total: 1 } });
    if (url === "admin/stores/s1") return store();
    if (url.endsWith("/referral-reward-preview")) return Promise.resolve({ eligible: false, reason: "This account has no referrer.", referrer_name: null, reward_percentage: 10 });
    if (url.endsWith("/activate-plan")) return activate();
    return Promise.resolve({});
  }) as never);
}

const renderPanel = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } })}>
      <WorklistPanel bucket="expiring" days={7} canGrantTrials canNotify={false} />
    </QueryClientProvider>,
  );

const openChangePlan = async () => {
  await userEvent.click(await screen.findByRole("button", { name: "Change plan" }));
  const dialog = within(await screen.findByRole("dialog", { name: "Change plan" }));
  await dialog.findByText("₦9,000");
  return dialog;
};

const confirm = (dialog: ReturnType<typeof within>) =>
  dialog.getAllByRole("button").find((button: HTMLElement) => /^(Record|Start) /.test(button.textContent ?? "")) as HTMLButtonElement;

describe("Subscription worklist uses the store's Change plan", () => {
  beforeEach(() => {
    Element.prototype.hasPointerCapture = Element.prototype.hasPointerCapture || (() => false);
    Element.prototype.scrollIntoView = Element.prototype.scrollIntoView || (() => {});
    request.mockReset();
    getSystemConfig.mockResolvedValue(config);
    vi.mocked(toast.error).mockClear();
    useAdminAuthStore.setState({ user: { id: "v1", email: "v@x.c", first_name: "V", last_name: "W", role: "super_admin" } as never });
  });

  it("records the plan against the store with how they paid", async () => {
    wire(() => Promise.resolve({ message: "ok" }));
    renderPanel();
    const dialog = await openChangePlan();

    await userEvent.click(confirm(dialog));

    await waitFor(() => expect(activateCalls()).toHaveLength(1));
    expect(activateCalls()[0][0]).toBe("admin/stores/s1/activate-plan");
    expect(activateCalls()[0][1]).toMatchObject({ method: "POST", body: { plan: "pro", payment_method: "transfer" } });
  });

  it("toasts the server's refusal and keeps the dialog open", async () => {
    wire(() => Promise.reject(new Error("The rebate reason field is required.")));
    renderPanel();
    const dialog = await openChangePlan();

    await userEvent.click(confirm(dialog));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Action Failed", { description: "The rebate reason field is required." }));
    expect(screen.getByRole("dialog", { name: "Change plan" })).toBeInTheDocument();
  });

  it("says the store is loading, then offers a retry when it cannot be loaded", async () => {
    let fail = true;
    wire(
      () => Promise.resolve({ message: "ok" }),
      () => (fail ? Promise.reject({ response: { status: 500 } }) : Promise.resolve(storeDetail)),
    );
    renderPanel();

    await userEvent.click(await screen.findByRole("button", { name: "Change plan" }));
    const loading = within(await screen.findByRole("dialog", { name: "Change plan" }));
    expect(await loading.findByText("The store could not be loaded.")).toBeInTheDocument();
    fail = false;
    await userEvent.click(loading.getByRole("button", { name: "Retry" }));

    expect(await within(await screen.findByRole("dialog", { name: "Change plan" })).findByText("₦9,000")).toBeInTheDocument();
  });
});
