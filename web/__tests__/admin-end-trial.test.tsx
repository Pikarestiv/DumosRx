import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ReactNode } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { EndTrialDialog } from "@/components/admin/end-trial-dialog";
import { StoreRowActions } from "@/components/admin/stores/store-row-actions";
import type { AdminPlanSchedule } from "@/lib/api/admin-hooks-plan-schedule";
import type { AdminStoreSummary } from "@/lib/types/admin";
import type { AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";

const { mockRequest } = vi.hoisted(() => ({ mockRequest: vi.fn() }));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/api/client", () => ({ webApiClient: { request: mockRequest } }));

const trial = { plan: "pro", is_trial: true, start_date: "2027-01-03T14:30:00+00:00", end_date: "2027-01-10T14:30:00+00:00" };

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } })}>
    {children}
  </QueryClientProvider>
);

function renderDialog(schedule: AdminPlanSchedule, onEnded = vi.fn(), onOpenChange = vi.fn()) {
  mockRequest.mockImplementation((url: string) =>
    url === "admin/users/bola/plan-schedule" ? Promise.resolve(schedule) : Promise.resolve({ message: "Trial ended" }),
  );
  render(
    <EndTrialDialog open onOpenChange={onOpenChange} target={{ kind: "users", id: "bola" }} targetName="Bola Ade" onEnded={onEnded} />,
    { wrapper },
  );
  return { onEnded, onOpenChange };
}

const endTrialCall = () => mockRequest.mock.calls.find(([url]) => url === "admin/users/bola/end-trial");

describe("ending a free trial from admin", () => {
  beforeEach(() => mockRequest.mockReset());

  it("states what the owner loses and ends the trial on confirm", async () => {
    const user = userEvent.setup();
    const { onEnded, onOpenChange } = renderDialog({ current: trial, scheduled: null });

    expect(
      await screen.findByText(/Bola Ade loses the rest of their Pro trial \(it was due to run until 10\/01\/2027 14:30\).*drops to the Free plan with no grace period/),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "End Trial" }));

    await waitFor(() => expect(endTrialCall()?.[1]).toEqual({ method: "POST" }));
    await waitFor(() => expect(onEnded).toHaveBeenCalledTimes(1));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("says a queued plan starts now instead of dropping to Free", async () => {
    renderDialog({
      current: trial,
      scheduled: { plan: "enterprise", is_trial: false, start_date: trial.end_date, end_date: "2027-02-10T14:30:00+00:00" },
    });

    expect(await screen.findByText(/Their queued Enterprise plan starts now instead, with its full term/)).toBeInTheDocument();
    expect(screen.queryByText(/drops to the Free plan/)).not.toBeInTheDocument();
  });

  it("cannot be confirmed when the current plan is paid, not a trial", async () => {
    renderDialog({ current: { ...trial, is_trial: false }, scheduled: null });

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
