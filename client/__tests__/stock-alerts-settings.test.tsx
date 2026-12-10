import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";

const { store } = vi.hoisted(() => ({
  store: {
    storeProfile: { id: "s1", expiry_warning_days: 90 } as Record<string, unknown>,
    updateStoreProfile: vi.fn(() => Promise.resolve()),
  },
}));

vi.mock("@/lib/context/store-context", () => ({ useStore: () => store }));

import { AlertSettings, parseExpiryDays } from "@/components/settings/alert-settings";

function Harness({ expiry = true }: { expiry?: boolean }) {
  const [lowStock, setLowStock] = useState(false);
  const [expiryAlert, setExpiryAlert] = useState(expiry);
  const [days, setDays] = useState("90");
  return (
    <AlertSettings
      lowStockAlert={lowStock}
      setLowStockAlert={setLowStock}
      expiryAlert={expiryAlert}
      setExpiryAlert={setExpiryAlert}
      expiryDays={days}
      setExpiryDays={setDays}
    />
  );
}

describe("Stock alerts save instantly", () => {
  beforeEach(() => store.updateStoreProfile.mockClear());

  it("saves a switch the moment it changes, with no Edit or Save button", () => {
    render(<Harness />);
    expect(screen.queryByRole("button", { name: /save|edit/i })).toBeNull();

    fireEvent.click(screen.getByRole("switch", { name: "Low stock warning" }));

    expect(store.updateStoreProfile).toHaveBeenCalledWith({ low_stock_warning: 1 });
    expect(screen.getByRole("status").textContent).toBe("Saved");
  });

  it("only shows the days box while the expiry warning is on", () => {
    render(<Harness expiry={false} />);
    expect(screen.queryByLabelText("Warn before expiry")).toBeNull();

    fireEvent.click(screen.getByRole("switch", { name: "Expiry warning" }));

    expect(store.updateStoreProfile).toHaveBeenCalledWith({ expiry_warning: 1 });
    expect(screen.getByLabelText("Warn before expiry")).toBeTruthy();
  });

  it("saves the days on blur, and puts back the saved value when the entry is not a whole number of days", () => {
    render(<Harness />);
    const days = screen.getByLabelText("Warn before expiry") as HTMLInputElement;

    fireEvent.change(days, { target: { value: "60" } });
    expect(store.updateStoreProfile).not.toHaveBeenCalled();
    fireEvent.blur(days);
    expect(store.updateStoreProfile).toHaveBeenCalledWith({ expiry_warning_days: 60 });

    store.updateStoreProfile.mockClear();
    fireEvent.change(days, { target: { value: "0" } });
    fireEvent.blur(days);
    expect(store.updateStoreProfile).not.toHaveBeenCalled();
    expect(days.value).toBe("90");
  });
});

describe("parseExpiryDays", () => {
  it.each([
    ["", null],
    ["0", null],
    ["-5", null],
    ["2.5", null],
    ["abc", null],
    ["3651", null],
    ["1", 1],
    [" 30 ", 30],
    ["3650", 3650],
  ])("reads %j as %j", (input, expected) => {
    expect(parseExpiryDays(input)).toBe(expected);
  });
});
