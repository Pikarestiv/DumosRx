import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { planButtonLabel } from "@/components/settings/billing/subscription-plan-card";
import { SubscriptionStatusAlert } from "@/components/settings/billing/subscription-status-alert";
import type { SubscriptionStatus } from "@/lib/types/subscription-plans";

describe("plan button wording", () => {
  it("never says Downgrade, and names the plan", () => {
    expect(planButtonLabel("Free", false, true, false)).toBe("Switch to Free");
    expect(planButtonLabel("Starter", false, true, true)).toBe("Switch to Starter");
    expect(planButtonLabel("Pro", false, false, false)).toBe("Choose Pro");
  });

  it("lets the trial or lapsing plan be subscribed to, and otherwise marks it current", () => {
    expect(planButtonLabel("Enterprise", true, false, true)).toBe("Subscribe");
    expect(planButtonLabel("Enterprise", true, false, false)).toBe("Current plan");
  });
});

const status = (overrides: Partial<SubscriptionStatus>) => ({ status: "active", plan: "enterprise", ...overrides }) as SubscriptionStatus;

describe("plan status card", () => {
  it("names the plan the user is on in its Subscribe button during a trial", () => {
    const onSubscribe = vi.fn();
    render(<SubscriptionStatusAlert subStatus={status({ is_trial: true, days_remaining: 12 })} onSubscribe={onSubscribe} />);

    expect(screen.getByText("Free trial")).toBeTruthy();
    expect(screen.getByText(/12 days left/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Subscribe to Enterprise" }));
    expect(onSubscribe).toHaveBeenCalledTimes(1);
  });

  it("asks for nothing while a paid plan is comfortably active", () => {
    render(<SubscriptionStatusAlert subStatus={status({ days_remaining: 200 })} onSubscribe={vi.fn()} />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText("Current plan")).toBeTruthy();
  });

  it("names the queued plan and its start instead of asking a trial user to subscribe", () => {
    render(
      <SubscriptionStatusAlert
        subStatus={status({
          plan: "pro",
          is_trial: true,
          days_remaining: 3,
          scheduled: { plan: "enterprise", starts_at: "2027-01-10T13:30:00+00:00", expires_at: "2027-02-10T13:30:00+00:00" },
        })}
        onSubscribe={vi.fn()}
      />,
    );

    expect(screen.getByText(/Your Enterprise plan starts on 10\/01\/2027 02:30 PM, when this one ends/)).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("never offers to subscribe to the Free plan", () => {
    render(<SubscriptionStatusAlert subStatus={status({ status: "inactive", plan: "free" })} onSubscribe={vi.fn()} />);
    expect(screen.queryByRole("button")).toBeNull();
  });
});
