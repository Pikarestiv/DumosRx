import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { useEffect, type ReactNode } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StoreDialogHost } from "@/components/admin/stores/store-dialog-host";
import { SharedActivatePlanDialog } from "@/components/admin/shared-activate-plan-dialog";
import { useStoreActions } from "@/hooks/use-store-actions";
import type { AdminPlanSchedule } from "@/lib/api/admin-hooks-plan-schedule";
import type { AdminStoreSummary } from "@/lib/types/admin";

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

function StoreActivatePlan() {
  const actions = useStoreActions(() => {});
  const { setSelectedStore, setIsActivatePlanDialogOpen } = actions.handlers;
  useEffect(() => {
    setSelectedStore(store);
    setIsActivatePlanDialogOpen(true);
  }, [setSelectedStore, setIsActivatePlanDialogOpen]);
  return <StoreDialogHost {...actions.dialogHost} />;
}

function renderDialog(schedule: AdminPlanSchedule) {
  mockRequest.mockImplementation((url: string) => {
    if (url === "admin/stores/s1/plan-schedule") return Promise.resolve(schedule);
    if (url === "admin/stores/s1/referral-reward-preview")
      return Promise.resolve({ eligible: false, reason: "This account has no referrer.", referrer_name: null, reward_percentage: 10 });
    return Promise.resolve({ message: "ok" });
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return render(<StoreActivatePlan />, { wrapper });
}

const activateBody = () => mockRequest.mock.calls.find(([url]) => url === "admin/stores/s1/activate-plan")?.[1].body;

describe("activate plan start choice", () => {
  beforeEach(() => {
    mockRequest.mockReset();
  });

  it("queues the plan after the current trial and names the handover time", async () => {
    const user = userEvent.setup();
    renderDialog({
      current: { plan: "pro", is_trial: true, start_date: "2027-01-03T14:30:00+00:00", end_date: trialEndingIso },
      scheduled: null,
    });

    expect(await screen.findByText(/Replaces the current Pro trial straight away; its time left until 10\/01\/2027 14:30 is not kept/)).toBeInTheDocument();

    await user.click(screen.getByRole("combobox", { name: "Start" }));
    await user.click(await screen.findByRole("option", { name: "After the current plan ends (10/01/2027 14:30)" }));
    expect(screen.getByText(/keeps running until 10\/01\/2027 14:30, then this plan takes over/)).toBeInTheDocument();

    await user.type(screen.getByPlaceholderText("e.g. 8000"), "8000");
    await user.click(screen.getByRole("button", { name: "Schedule Plan" }));

    await waitFor(() => expect(activateBody()).toBeDefined());
    expect(activateBody()).toEqual({
      plan: "pro",
      billing_cycle: "monthly",
      amount: 8000,
      reference: undefined,
      award_referral_reward: false,
      start: "after_current",
    });
  });

  it("starts now by default", async () => {
    const user = userEvent.setup();
    renderDialog({
      current: { plan: "pro", is_trial: true, start_date: "2027-01-03T14:30:00+00:00", end_date: trialEndingIso },
      scheduled: null,
    });

    await screen.findByText(/Replaces the current Pro trial/);
    await user.type(screen.getByPlaceholderText("e.g. 8000"), "8000");
    await user.click(screen.getByRole("button", { name: "Activate Plan" }));

    await waitFor(() => expect(activateBody()).toBeDefined());
    expect(activateBody().start).toBe("now");
  });

  it("offers no queue when there is no current plan", async () => {
    const user = userEvent.setup();
    renderDialog({ current: null, scheduled: null });

    expect(await screen.findByText("No current plan, so this plan starts now.")).toBeInTheDocument();
    await user.click(screen.getByRole("combobox", { name: "Start" }));
    expect(await screen.findByRole("option", { name: "After the current plan ends" })).toHaveAttribute("aria-disabled", "true");
  });

  it("blocks a second activation while a plan is already queued", async () => {
    const user = userEvent.setup();
    renderDialog({
      current: { plan: "pro", is_trial: true, start_date: "2027-01-03T14:30:00+00:00", end_date: trialEndingIso },
      scheduled: { plan: "enterprise", is_trial: false, start_date: trialEndingIso, end_date: "2027-02-10T14:30:00+00:00" },
    });

    expect(await screen.findByText(/Enterprise plan already scheduled to start on 10\/01\/2027 14:30/)).toBeInTheDocument();
    await user.type(screen.getByPlaceholderText("e.g. 8000"), "8000");
    expect(screen.getByRole("button", { name: "Activate Plan" })).toBeDisabled();
    expect(activateBody()).toBeUndefined();
  });

  it("starts from a blank form when it reopens for another account", async () => {
    const user = userEvent.setup();
    const current = { plan: "pro", is_trial: true, start_date: "2027-01-03T14:30:00+00:00", end_date: trialEndingIso };
    mockRequest.mockImplementation((url: string) =>
      Promise.resolve(url.endsWith("plan-schedule") ? { current, scheduled: null } : { eligible: false, reason: "No referrer.", referrer_name: null, reward_percentage: 10 }),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    const dialog = (open: boolean, id: string) => (
      <QueryClientProvider client={client}>
        <SharedActivatePlanDialog open={open} onOpenChange={() => {}} target={{ kind: "stores", id }} onConfirm={() => {}} isPending={false} />
      </QueryClientProvider>
    );
    const { rerender } = render(dialog(true, "s1"));

    await screen.findByText(/Replaces the current Pro trial/);
    await user.click(screen.getByRole("combobox", { name: "Start" }));
    await user.click(await screen.findByRole("option", { name: /After the current plan ends/ }));
    await user.type(screen.getByPlaceholderText("e.g. 8000"), "8000");
    await user.type(screen.getByPlaceholderText("e.g. bank ref number"), "REF-1");

    rerender(dialog(false, "s1"));
    rerender(dialog(true, "s2"));

    await screen.findByText(/Replaces the current Pro trial/);
    expect(screen.getByRole("combobox", { name: "Start" })).toHaveTextContent("Now");
    expect(screen.getByPlaceholderText("e.g. 8000")).toHaveValue(null);
    expect(screen.getByPlaceholderText("e.g. bank ref number")).toHaveValue("");
  });

  it("cannot be confirmed until the current plan has loaded", async () => {
    const user = userEvent.setup();
    mockRequest.mockImplementation((url: string) =>
      url.endsWith("plan-schedule") ? new Promise(() => {}) : Promise.resolve({ eligible: false, reason: "No referrer.", referrer_name: null, reward_percentage: 10 }),
    );
    const onConfirm = vi.fn();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    render(
      <QueryClientProvider client={client}>
        <SharedActivatePlanDialog open onOpenChange={() => {}} target={{ kind: "stores", id: "s1" }} onConfirm={onConfirm} isPending={false} />
      </QueryClientProvider>,
    );

    expect(await screen.findByText("Checking the current plan...")).toBeInTheDocument();
    await user.type(screen.getByPlaceholderText("e.g. 8000"), "8000");
    const confirm = screen.getByRole("button", { name: "Activate Plan" });
    expect(confirm).toBeDisabled();
    await user.click(confirm);
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
