import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act, cleanup } from "@testing-library/react";
import type { RecentUser } from "@/lib/context/auth-context";
import { recordLoginFailure } from "@/lib/utils/login-lockout";

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
(
  globalThis as unknown as { ResizeObserver: typeof ResizeObserverStub }
).ResizeObserver = ResizeObserverStub;
document.elementFromPoint = () => null;

vi.mock("framer-motion", () => import("./helpers/framer-motion-stub"));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

const toastError = vi.fn();
vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: (...args: unknown[]) => toastError(...args) },
}));

let isTouch = false;
vi.mock("@/lib/hooks/use-is-touch-device", () => ({
  useIsTouchDevice: () => isTouch,
}));

const login = vi.fn();
vi.mock("@/lib/context/auth-context", () => ({
  useAuth: () => ({ login }),
}));

import { LockScreen } from "@/components/auth/lock-screen";

const ADA: RecentUser = {
  id: "u1",
  first_name: "Ada",
  last_name: "Ola",
  username: "ada",
  role: "sales_staff",
  last_login: new Date().toISOString(),
};

function renderLockScreen() {
  return render(
    <LockScreen
      recentUsers={[ADA]}
      onLoginAsOther={vi.fn()}
      onUnlockSuccess={vi.fn()}
      defaultUser={ADA}
    />,
  );
}

const pinInput = () => screen.getByLabelText("PIN") as HTMLInputElement;

async function flush(ms = 200) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function tapPin(digits: string) {
  for (const digit of digits) {
    fireEvent.click(screen.getByRole("button", { name: digit }));
  }
  await flush();
}

describe("lock screen PIN feedback", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    login.mockReset();
    toastError.mockReset();
    isTouch = false;
  });

  afterEach(async () => {
    cleanup();
    await vi.runOnlyPendingTimersAsync();
    vi.useRealTimers();
  });

  it("keeps the wrong-PIN message until the next digit and shows no duplicate toast", async () => {
    isTouch = true;
    login.mockResolvedValue(false);
    renderLockScreen();

    await tapPin("1234");
    await flush(2000);

    expect(login).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("alert").textContent).toMatch(/incorrect pin/i);
    expect(toastError).not.toHaveBeenCalled();

    await tapPin("5");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("clears the wrong-PIN message when switching user", async () => {
    login.mockResolvedValue(false);
    renderLockScreen();

    fireEvent.change(pinInput(), { target: { value: "1234" } });
    await flush();
    expect(screen.getByRole("alert")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /switch user/i }));
    fireEvent.click(screen.getByRole("button", { name: /ada/i }));

    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("clears the PIN after a non-PIN failure so the next attempt can auto-submit", async () => {
    login.mockRejectedValueOnce(new Error("Database not ready")).mockResolvedValue(false);
    vi.spyOn(console, "error").mockImplementation(() => {});
    renderLockScreen();

    fireEvent.change(pinInput(), { target: { value: "1234" } });
    await flush();

    expect(toastError).toHaveBeenCalledWith("Database not ready");
    expect(pinInput().value).toBe("");

    fireEvent.change(pinInput(), { target: { value: "1234" } });
    await flush();
    expect(login).toHaveBeenCalledTimes(2);
  });

  it("focuses the PIN input when a lockout ends", async () => {
    for (let i = 0; i < 5; i++) recordLoginFailure(ADA.username);
    renderLockScreen();
    expect(pinInput().disabled).toBe(true);

    await flush(31_000);

    expect(pinInput().disabled).toBe(false);
    expect(document.activeElement).toBe(pinInput());
  });
});
