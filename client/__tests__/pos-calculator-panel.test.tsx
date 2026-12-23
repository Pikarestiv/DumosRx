import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { ResponsiveModal } from "@/components/ui/responsive-modal";
import { CalculatorButton } from "@/components/pos/calculator/calculator-button";
import { PosCalculatorHost } from "@/components/pos/calculator/pos-calculator-host";
import { usePosCalculator } from "@/lib/store/use-pos-calculator";
import { CALCULATOR_KEY_SETTLE_MS } from "@/lib/hooks/use-calculator-keyboard";
import { usePOSKeyboardShortcuts } from "@/lib/hooks/use-pos-keyboard-shortcuts";

vi.mock("@/hooks/use-media-query", () => ({ useMediaQuery: () => true }));

function renderPos(cartTotal = 7250) {
  return render(
    <>
      <input aria-label="Search products" />
      <CalculatorButton />
      <PosCalculatorHost cartTotal={cartTotal} currencyCode="NGN" />
    </>,
  );
}

const panel = () => screen.getByRole("region", { name: "Calculator" });
const answer = () => within(panel()).getByRole("status", { name: "Answer" });
const tap = (name: string | RegExp) => fireEvent.click(within(panel()).getByRole("button", { name }));

describe("POS calculator panel", () => {
  beforeEach(() => usePosCalculator.getState().reset());
  afterEach(() => vi.useRealTimers());

  it("opens from the button without taking focus from the search field, and computes a discount", () => {
    renderPos();
    const search = screen.getByLabelText("Search products");
    search.focus();

    fireEvent.click(screen.getByRole("button", { name: "Calculator" }));
    expect(screen.getByRole("button", { name: "Calculator" }).getAttribute("aria-pressed")).toBe("true");
    expect(document.activeElement).toBe(search);

    tap(/Cart total/);
    tap("Minus");
    tap("1");
    tap("0");
    tap("Percent");

    expect(answer().textContent).toBe("6,525");
    expect(document.activeElement).toBe(search);
  });

  it("hides the cart total button when the cart is empty", () => {
    renderPos(0);
    act(() => usePosCalculator.getState().toggle());
    expect(within(panel()).queryByRole("button", { name: /Cart total/ })).toBeNull();
    expect((within(panel()).getByRole("button", { name: "Copy" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("saves a finished sum to history and reuses its answer", () => {
    renderPos();
    act(() => usePosCalculator.getState().toggle());
    tap("2");
    tap("Plus");
    tap("3");
    tap("Equals");
    tap("History");

    const row = within(panel()).getByRole("button", { name: "2 + 3 = 5" });
    tap("Clear");
    expect(within(panel()).getByText("No calculations yet")).toBeTruthy();
    expect(row.isConnected).toBe(false);
  });

  it("reuses a history answer in the next calculation", () => {
    renderPos();
    act(() => usePosCalculator.getState().toggle());
    for (const name of ["9", "Multiply", "2", "Equals", "Plus", "History"]) tap(name);

    tap("9 × 2 = 18");

    expect(answer().textContent).toBe("36");
  });

  it("types from the keyboard only when the display is focused", () => {
    vi.useFakeTimers();
    renderPos();
    act(() => usePosCalculator.getState().toggle());
    const display = within(panel()).getByLabelText(/Calculator display/);

    for (const key of ["1", "2", "x", "3"]) {
      fireEvent.keyDown(display, { key });
      act(() => {
      vi.advanceTimersByTime(CALCULATOR_KEY_SETTLE_MS + 10);
    });
    }

    expect(answer().textContent).toBe("36");
  });

  it("drops a barcode-speed burst so a scan never lands in the calculator", () => {
    vi.useFakeTimers();
    renderPos();
    act(() => usePosCalculator.getState().toggle());
    const display = within(panel()).getByLabelText(/Calculator display/);

    for (const key of "5012345678900") fireEvent.keyDown(display, { key });
    act(() => {
      vi.advanceTimersByTime(CALCULATOR_KEY_SETTLE_MS + 10);
    });

    expect(answer().textContent).toBe("0");
  });

  it("closes on Escape from the display and keeps the sum for next time", () => {
    renderPos();
    act(() => usePosCalculator.getState().toggle());
    tap("4");
    fireEvent.keyDown(within(panel()).getByLabelText(/Calculator display/), { key: "Escape" });
    expect(screen.queryByRole("region", { name: "Calculator" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Calculator" }));
    expect(answer().textContent).toBe("4");
  });

  it("closes on Escape without also firing the POS's own Escape shortcut", () => {
    const setShowClearCartDialog = vi.fn();
    const setSearchTerm = vi.fn();
    function PosShortcuts() {
      usePOSKeyboardShortcuts({
        searchInputRef: { current: null },
        cartLength: 3,
        selectedCustomer: null,
        showPaymentDialog: false,
        setShowPaymentDialog: () => {},
        showReceiptDialog: false,
        setShowReceiptDialog: () => {},
        searchTerm: "",
        setSearchTerm,
        setShowClearCartDialog,
        setPaymentMethod: () => {},
      });
      return null;
    }
    render(<PosShortcuts />);
    renderPos();
    act(() => usePosCalculator.getState().toggle());

    fireEvent.keyDown(within(panel()).getByLabelText(/Calculator display/), { key: "Escape" });

    expect(screen.queryByRole("region", { name: "Calculator" })).toBeNull();
    expect(setShowClearCartDialog).not.toHaveBeenCalled();
    expect(setSearchTerm).not.toHaveBeenCalled();
  });

  it("leaves Alt + C alone while typing in a text field so Option + C can still type", () => {
    renderPos();
    const search = screen.getByLabelText("Search products");
    const notPrevented = fireEvent.keyDown(search, { key: "ç", code: "KeyC", altKey: true });
    expect(notPrevented).toBe(true);
    expect(screen.queryByRole("region", { name: "Calculator" })).toBeNull();
  });

  it("toggles with Alt + C", () => {
    renderPos();
    fireEvent.keyDown(window, { key: "ç", code: "KeyC", altKey: true });
    expect(panel()).toBeTruthy();
    fireEvent.keyDown(window, { key: "ç", code: "KeyC", altKey: true });
    expect(screen.queryByRole("region", { name: "Calculator" })).toBeNull();
  });

  it("leaves the checkout dialog open while its keys are pressed", () => {
    vi.useFakeTimers();
    const onOpenChange = vi.fn();
    render(
      <>
        <ResponsiveModal open onOpenChange={onOpenChange} title="Payment" headerActions={<CalculatorButton />}>
          <input aria-label="Amount paid" defaultValue="4000" />
        </ResponsiveModal>
        <PosCalculatorHost cartTotal={7250} currencyCode="NGN" />
      </>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Calculator" }));
    act(() => {
      vi.advanceTimersByTime(1);
    });
    const seven = within(panel()).getByRole("button", { name: "7" });
    fireEvent.pointerDown(seven);
    fireEvent.mouseDown(seven);
    fireEvent.click(seven);

    expect(onOpenChange).not.toHaveBeenCalled();
    expect(answer().textContent).toBe("7");
    expect((screen.getByLabelText("Amount paid") as HTMLInputElement).value).toBe("4000");
  });
});
