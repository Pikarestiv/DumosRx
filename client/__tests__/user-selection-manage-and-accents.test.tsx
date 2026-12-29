import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ComponentProps } from "react";
import { render, screen, fireEvent, within } from "@testing-library/react";
import type { RecentUser } from "@/lib/context/auth-context";
import { drainInputOtpSyncTimeouts } from "./helpers/input-otp-timers";

drainInputOtpSyncTimeouts();

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
(
  globalThis as unknown as { ResizeObserver: typeof ResizeObserverStub }
).ResizeObserver = ResizeObserverStub;

vi.mock("framer-motion", () => import("./helpers/framer-motion-stub"));

vi.mock("@/lib/hooks/use-is-touch-device", () => ({
  useIsTouchDevice: () => false,
}));

import { UserSelection } from "@/components/auth/user-selection";
import { PinEntry } from "@/components/auth/pin-entry";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

function staff(id: string, first: string, last: string): RecentUser {
  return {
    id,
    first_name: first,
    last_name: last,
    username: id,
    role: "sales_staff",
    last_login: new Date().toISOString(),
  };
}

const CHIOMA_A = staff("u-chioma-a", "Chioma", "Adeyemi");
const CHIOMA_O = staff("u-chioma-o", "Chioma", "Okafor");
const BEM = staff("u-bem", "Bem", "Tor");

function renderPicker(users: RecentUser[], overrides: Partial<ComponentProps<typeof UserSelection>> = {}) {
  return render(
    <UserSelection
      recentUsers={users}
      onSelectUser={vi.fn()}
      onRemoveUser={vi.fn()}
      onLoginAsOther={vi.fn()}
      {...overrides}
    />,
  );
}

const initialsClass = (container: HTMLElement, initials: string) =>
  within(container)
    .getByText(initials)
    .className.split(" ")
    .filter((c) => /^(dark:)?text-(primary|[a-z]+-[0-9]+)$/.test(c))
    .join(" ");

describe("profile picker", () => {
  beforeEach(() => localStorage.clear());

  it("keeps each person's avatar colour when the list reorders, and matches it on the PIN screen", () => {
    const first = renderPicker([BEM, CHIOMA_O]);
    const bemColour = initialsClass(first.container, "BT");
    const chiomaColour = initialsClass(first.container, "CO");
    expect(bemColour).toMatch(/^text-/);
    first.unmount();

    const reordered = renderPicker([CHIOMA_O, BEM]);
    expect(initialsClass(reordered.container, "BT")).toBe(bemColour);
    expect(initialsClass(reordered.container, "CO")).toBe(chiomaColour);
    reordered.unmount();

    const pin = render(
      <PinEntry
        selectedUser={BEM}
        pin=""
        setPin={vi.fn()}
        isLoading={false}
        hasError={false}
        handleLogin={vi.fn()}
        onAutoSubmit={vi.fn()}
        onBack={vi.fn()}
      />,
    );
    expect(initialsClass(pin.container, "BT")).toBe(bemColour);
  });

  it("adds the last initial when two people share a first name", () => {
    renderPicker([CHIOMA_A, CHIOMA_O, BEM]);

    expect(screen.getByText("Chioma A.")).toBeTruthy();
    expect(screen.getByText("Chioma O.")).toBeTruthy();
    expect(screen.getByText("Bem")).toBeTruthy();
  });

  it("does not sign in from a tile while managing, and Done returns to normal", () => {
    const onSelectUser = vi.fn();
    renderPicker([BEM, CHIOMA_O], { onSelectUser });

    fireEvent.click(screen.getByRole("button", { name: "Manage" }));
    fireEvent.click(screen.getByRole("button", { name: /bem sales staff/i }));
    expect(onSelectUser).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /remove bem from this device/i }));
    expect(screen.getByRole("button", { name: /^remove$/i })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /cancel/i }));

    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    fireEvent.click(screen.getByRole("button", { name: /bem sales staff/i }));
    expect(onSelectUser).toHaveBeenCalledWith(BEM);
  });

  it("does not show the keyboard lock tip on the lock screen", () => {
    renderPicker([BEM]);
    expect(screen.queryByText(/to lock the app/i)).toBeNull();
  });
});

describe("ConfirmDialog with requirePin", () => {
  it("keeps Confirm disabled until all four digits are entered", () => {
    render(
      <ConfirmDialog
        open
        onOpenChange={vi.fn()}
        title="Delete"
        description="Sure?"
        confirmLabel="Confirm"
        requirePin
        onConfirm={vi.fn()}
      />,
    );
    const input = document.querySelector("input") as HTMLInputElement;
    const confirm = screen.getByRole("button", { name: "Confirm" }) as HTMLButtonElement;

    fireEvent.change(input, { target: { value: "1" } });
    expect(confirm.disabled).toBe(true);
    fireEvent.change(input, { target: { value: "123" } });
    expect(confirm.disabled).toBe(true);
    fireEvent.change(input, { target: { value: "1234" } });
    expect(confirm.disabled).toBe(false);
  });
});
