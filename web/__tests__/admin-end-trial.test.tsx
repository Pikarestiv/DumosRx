import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ReactNode } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { EndTrialDialog } from "@/components/admin/end-trial-dialog";
import { StoreRowActions } from "@/components/admin/stores/store-row-actions";
import { toSummary } from "@/lib/admin/store-detail-summary";
import { detailStore } from "./helpers/admin-store-detail";
import { toast } from "sonner";
import { useAdminAuthStore } from "@/lib/store/use-admin-auth-store";
import type { AdminPlanSchedule } from "@/lib/api/admin-hooks-plan-schedule";
import type { AdminStoreSummary } from "@/lib/types/admin";
import type { AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";

const { mockRequest } = vi.hoisted(() => ({ mockRequest: vi.fn() }));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/api/client", () => ({ webApiClient: { request: mockRequest, getSystemConfig: vi.fn() } }));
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

describe("End trial store menu entry", () => {
  const store = { id: "s1", name: "Kemi Pharmacy", owner: "Kemi", email: "k@x.com", plan: "pro", status: "Active", date: "Jan 02, 2026" } as AdminStoreSummary;
  const noop = () => undefined;

  const renderMenu = (store: AdminStoreSummary, permissions: string[], surface: "list" | "detail" = "list", handleOpenEndTrial = vi.fn()) => {
    useAdminAuthStore.setState({ user: { id: "u1", email: "a@b.c", role: "admin", effective_permissions: permissions } as never });
    render(
      <StoreRowActions
        store={store}
        surface={surface}
        pendingStoreId={null}
        router={{ push: vi.fn() } as unknown as AppRouterInstance}
        handleImpersonate={noop}
        handleViewBilling={noop}
        handleOpenHelpSignIn={noop}
        handleOpenSuspend={noop}
        handleOpenChangePlan={noop}
        handleOpenEndTrial={handleOpenEndTrial}
        handleUnsuspend={noop}
        handleToggleDemo={noop}
        handleArchive={noop}
        handleRestore={noop}
        handlePurge={noop}
      />,
    );
    return handleOpenEndTrial;
  };

  const openMenu = async () => {
    await userEvent.click(screen.getByRole("button", { name: /^More$|actions for/i }));
    await screen.findByRole("menuitem", { name: "Change plan" });
  };

  it("is offered to a grant_trials holder and opens the confirmation for that store", async () => {
    const onTrial = { ...store, on_trial: true };
    const open = renderMenu(onTrial, ["grant_trials"]);
    await openMenu();

    await userEvent.click(screen.getByRole("menuitem", { name: "End trial" }));
    expect(open).toHaveBeenCalledWith(onTrial);
  });

  it("is hidden for a store that is not on an active trial", async () => {
    renderMenu({ ...store, on_trial: false }, ["grant_trials"]);
    await openMenu();

    expect(screen.queryByRole("menuitem", { name: "End trial" })).not.toBeInTheDocument();
  });

  it("is hidden without grant_trials", async () => {
    renderMenu({ ...store, on_trial: true }, ["impersonate_store"]);
    await userEvent.click(screen.getByRole("button", { name: /^More$|actions for/i }));
    await screen.findByRole("menuitem", { name: "Help them sign in" });

    expect(screen.queryByRole("menuitem", { name: "End trial" })).not.toBeInTheDocument();
  });

  it("is offered on the store page when the detail says the store is on an active trial", async () => {
    renderMenu(toSummary(detailStore({ on_trial: true })), ["grant_trials"], "detail");
    await openMenu();

    expect(screen.getByRole("menuitem", { name: "End trial" })).toBeInTheDocument();
  });

  it("is not offered on the store page when it is not", async () => {
    renderMenu(toSummary(detailStore({ on_trial: false })), ["grant_trials"], "detail");
    await openMenu();

    expect(screen.queryByRole("menuitem", { name: "End trial" })).not.toBeInTheDocument();
  });
});
