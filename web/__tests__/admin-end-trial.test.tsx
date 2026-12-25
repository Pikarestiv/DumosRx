import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ReactNode } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { EndTrialDialog } from "@/components/admin/end-trial-dialog";
import { StoreRowActions } from "@/components/admin/stores/store-row-actions";
import { StoreDetailActions } from "@/components/admin/stores/details/store-detail-actions";
import { toast } from "sonner";
import { useAdminAuthStore } from "@/lib/store/use-admin-auth-store";
import type { AdminStoreDetail } from "@/lib/types/admin-store-detail";
import type { AdminPlanSchedule } from "@/lib/api/admin-hooks-plan-schedule";
import type { AdminStoreSummary } from "@/lib/types/admin";
import type { AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";

const { mockRequest } = vi.hoisted(() => ({ mockRequest: vi.fn() }));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/api/client", () => ({ webApiClient: { request: mockRequest } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const trial = { plan: "pro", is_trial: true, start_date: "2027-01-03T14:30:00+00:00", end_date: "2027-01-10T14:30:00+00:00" };
const queued = { plan: "enterprise", is_trial: false, start_date: trial.end_date, end_date: "2027-02-10T14:30:00+00:00" };

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } })}>
    {children}
  </QueryClientProvider>
);

const schedule = (overrides: Partial<AdminPlanSchedule> = {}): AdminPlanSchedule => ({
  current: trial,
  scheduled: null,
  trial,
  covered_after_trial_until: null,
  ...overrides,
});

function renderDialog(plan: AdminPlanSchedule, onEnded = vi.fn(), onOpenChange = vi.fn(), endTrial: () => Promise<unknown> = () => Promise.resolve({ message: "Trial ended" })) {
  mockRequest.mockImplementation((url: string) =>
    url === "admin/users/bola/plan-schedule" ? Promise.resolve(plan) : endTrial(),
  );
  render(
    <EndTrialDialog open onOpenChange={onOpenChange} target={{ kind: "users", id: "bola" }} targetName="Bola Ade" onEnded={onEnded} />,
    { wrapper },
  );
  return { onEnded, onOpenChange };
}

const endTrialCall = () => mockRequest.mock.calls.find(([url]) => url === "admin/users/bola/end-trial");

describe("ending a free trial from admin", () => {
  beforeEach(() => {
    mockRequest.mockReset();
    vi.mocked(toast.error).mockClear();
  });

  it("states what the owner loses and ends the trial on confirm", async () => {
    const user = userEvent.setup();
    const { onEnded, onOpenChange } = renderDialog(schedule());

    expect(
      await screen.findByText(/Bola Ade loses the rest of their Pro trial \(it was due to run until 10\/01\/2027 14:30\).*drops to the Free plan with no grace period/),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "End Trial" }));

    await waitFor(() => expect(endTrialCall()?.[1]).toEqual({ method: "POST" }));
    await waitFor(() => expect(onEnded).toHaveBeenCalledTimes(1));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("says a queued plan starts now instead of dropping to Free", async () => {
    renderDialog(schedule({ scheduled: queued }));

    expect(await screen.findByText(/Their queued Enterprise plan starts now instead, with its full term/)).toBeInTheDocument();
    expect(screen.queryByText(/drops to the Free plan/)).not.toBeInTheDocument();
  });

  it("says a queued plan waits for another plan that still covers the account", async () => {
    renderDialog(schedule({ scheduled: queued, covered_after_trial_until: "2027-01-06T09:00:00+00:00" }));

    expect(await screen.findByText(/Their queued Enterprise plan moves up to start on 06\/01\/2027 09:00, when their other plan ends, with its full term/)).toBeInTheDocument();
    expect(screen.queryByText(/starts now/)).not.toBeInTheDocument();
  });

  it("says another covering plan keeps running instead of dropping to Free", async () => {
    renderDialog(schedule({ covered_after_trial_until: "2027-01-06T09:00:00+00:00" }));

    expect(await screen.findByText(/Their other plan keeps running until 06\/01\/2027 09:00/)).toBeInTheDocument();
    expect(screen.queryByText(/drops to the Free plan/)).not.toBeInTheDocument();
  });

  it("stays open and disabled while ending, and stays open when it fails", async () => {
    const user = userEvent.setup();
    let fail: (error: Error) => void = () => {};
    const { onEnded, onOpenChange } = renderDialog(schedule(), vi.fn(), vi.fn(), () => new Promise((_, reject) => { fail = reject; }));

    await screen.findByText(/loses the rest of their Pro trial/);
    await user.click(screen.getByRole("button", { name: "End Trial" }));

    await waitFor(() => expect(screen.getByRole("button", { name: "End Trial" })).toBeDisabled());
    expect(onOpenChange).not.toHaveBeenCalledWith(false);

    fail(new Error("This account has no active free trial to end."));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(onEnded).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "End Trial" })).toBeEnabled();
  });

  it("cannot be confirmed when the current plan is paid, not a trial", async () => {
    renderDialog(schedule({ current: { ...trial, is_trial: false }, trial: null }));

    expect(await screen.findByText("Bola Ade has no active free trial to end.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "End Trial" })).toBeDisabled();
    expect(endTrialCall()).toBeUndefined();
  });
});

describe("End Trial store menu entry", () => {
  const store = { id: "s1", name: "Kemi Pharmacy", owner: "Kemi", email: "k@x.com", plan: "pro", status: "Active", date: "Jan 02, 2026" } as AdminStoreSummary;
  const noop = () => undefined;

  const renderMenu = (canGrantTrials: boolean, setIsEndTrialDialogOpen = vi.fn(), onTrial = true) => {
    render(
      <StoreRowActions
        store={{ ...store, on_trial: onTrial }}
        isSuperAdmin={false}
        canGrantTrials={canGrantTrials}
        canImpersonate={false}
        canManageAccountStatus={false}
        pendingStoreId={null}
        router={{ push: vi.fn() } as unknown as AppRouterInstance}
        handleImpersonate={noop}
        handleViewBilling={noop}
        setSelectedStore={noop}
        setIsSuspendDialogOpen={noop}
        setIsTrialDialogOpen={noop}
        setIsActivatePlanDialogOpen={noop}
        setIsEndTrialDialogOpen={setIsEndTrialDialogOpen}
        handleUnsuspend={noop}
        handleToggleDemo={noop}
        handleArchive={noop}
        handleRestore={noop}
        handlePurge={noop}
      />,
    );
    return setIsEndTrialDialogOpen;
  };

  const openMenu = async () => {
    await userEvent.click(screen.getByRole("button", { name: /actions for/i }));
    await screen.findByText("View Store Details");
  };

  it("is offered to a grant_trials holder and opens the confirmation", async () => {
    const open = renderMenu(true);
    await openMenu();

    await userEvent.click(screen.getByText("End Trial"));
    expect(open).toHaveBeenCalledWith(true);
  });

  it("is hidden for a store that is not on an active trial", async () => {
    renderMenu(true, vi.fn(), false);
    await openMenu();

    expect(screen.getByText("Activate Paid Plan")).toBeInTheDocument();
    expect(screen.queryByText("End Trial")).not.toBeInTheDocument();
  });

  it("is hidden without grant_trials", async () => {
    renderMenu(false);
    await openMenu();

    expect(screen.queryByText("End Trial")).not.toBeInTheDocument();
  });
});

describe("End Trial on the store detail page", () => {
  const detail = (onTrial: boolean) =>
    ({
      id: "s1",
      name: "Kemi Pharmacy",
      status: "Active",
      is_demo: false,
      is_archived: false,
      archived_at: null,
      owner: { name: "Kemi", email: "k@x.com" },
      subscription: { plan: "pro", is_trial: onTrial },
      on_trial: onTrial,
      account_manager: null,
      account_manager_is_explicit: false,
      sync: { device_id: null },
    }) as unknown as AdminStoreDetail;

  const renderDetail = (onTrial: boolean) => {
    useAdminAuthStore.setState({ user: { role: "super_admin", effective_permissions: [] } as never });
    render(<StoreDetailActions store={detail(onTrial)} onChanged={() => {}} />, { wrapper });
  };

  it("is offered when the store is on an active trial", async () => {
    renderDetail(true);
    await userEvent.click(screen.getByRole("button", { name: "Actions for Kemi Pharmacy" }));

    expect(await screen.findByText("End Trial")).toBeInTheDocument();
  });

  it("is not offered when it is not", async () => {
    renderDetail(false);
    await userEvent.click(screen.getByRole("button", { name: "Actions for Kemi Pharmacy" }));

    expect(await screen.findByText("Activate Paid Plan")).toBeInTheDocument();
    expect(screen.queryByText("End Trial")).not.toBeInTheDocument();
  });
});
