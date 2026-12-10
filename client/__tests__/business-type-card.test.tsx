import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { STORE_TYPES, type StoreType } from "@/lib/constants/store-types";
import { BusinessVerticalCard } from "@/components/settings/store/business-vertical-card";

Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }),
});

const onSwitch = vi.fn();

function renderCard(storeType: StoreType = "pharmacy") {
  render(<BusinessVerticalCard storeType={storeType} storeName="Ada Pharmacy" handleSwitchVertical={onSwitch} />);
}

const option = (name: string) => within(screen.getByRole("group", { name: "Business types" })).getByRole("button", { name: new RegExp(`^${name}`) });
const continueButton = () => screen.getByRole("button", { name: "Continue" }) as HTMLButtonElement;

function openAndChoose(name: string) {
  fireEvent.click(screen.getByRole("button", { name: "Change business type" }));
  fireEvent.click(option(name));
  fireEvent.click(continueButton());
}

beforeEach(() => onSwitch.mockReset());

describe("Business type card", () => {
  it("shows the current type for this store with a Change button, and no claim about other branches", () => {
    renderCard();
    const card = screen.getByRole("region", { name: "Business type" });

    expect(within(card).getByText("Pharmacy")).toBeTruthy();
    expect(within(card).getByText("Applies to Ada Pharmacy")).toBeTruthy();
    expect(card.textContent).toMatch(/Each branch has its own/);
    expect(card.textContent).not.toMatch(/every branch|set up your account/i);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("picking a new type", () => {
  it("lists every type in order and marks the current one", () => {
    renderCard();
    fireEvent.click(screen.getByRole("button", { name: "Change business type" }));

    const dialog = screen.getByRole("dialog", { name: "Change business type" });
    const options = within(within(dialog).getByRole("group", { name: "Business types" })).getAllByRole("button");
    expect(options.map((o) => o.textContent?.replace("Current", ""))).toEqual(STORE_TYPES.map((t) => t.label));
    expect(option("Pharmacy").getAttribute("aria-pressed")).toBe("true");
    expect(within(option("Pharmacy")).getByText("Current")).toBeTruthy();
    expect(within(option("Supermarket")).queryByText("Current")).toBeNull();
  });

  it("keeps Continue disabled until a different type is chosen", () => {
    renderCard();
    fireEvent.click(screen.getByRole("button", { name: "Change business type" }));
    expect(continueButton().disabled).toBe(true);

    fireEvent.click(option("Grocery"));
    expect(continueButton().disabled).toBe(false);
    expect(option("Grocery").getAttribute("aria-pressed")).toBe("true");
    expect(option("Pharmacy").getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(option("Pharmacy"));
    expect(continueButton().disabled).toBe(true);
  });

  it("Cancel closes without switching", () => {
    renderCard();
    fireEvent.click(screen.getByRole("button", { name: "Change business type" }));
    fireEvent.click(option("Grocery"));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(onSwitch).not.toHaveBeenCalled();
  });
});

describe("confirming the switch", () => {
  it("names both types, lists what changes for that pair, and switches only on confirm", () => {
    renderCard();
    openAndChoose("Restaurant & Food");

    const dialog = screen.getByRole("dialog", { name: "Switch from Pharmacy to Restaurant & Food?" });
    expect(within(dialog).getByText(/changes Ada Pharmacy only/)).toBeTruthy();
    expect(within(dialog).getByText("Prescriptions leaves the menu. Saved prescriptions are kept.")).toBeTruthy();
    expect(within(dialog).getByText(/Menu items can have add-ons/)).toBeTruthy();
    expect(within(dialog).getByText("Nothing is deleted. Your products, sales, customers and reports stay.")).toBeTruthy();
    expect(onSwitch).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole("button", { name: "Switch to Restaurant & Food" }));
    expect(onSwitch).toHaveBeenCalledTimes(1);
    expect(onSwitch).toHaveBeenCalledWith("restaurant");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("Back returns to the picker with the choice kept", () => {
    renderCard();
    openAndChoose("Hardware & Building Materials");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));

    expect(screen.getByRole("dialog", { name: "Change business type" })).toBeTruthy();
    expect(option("Hardware & Building Materials").getAttribute("aria-pressed")).toBe("true");
    expect(onSwitch).not.toHaveBeenCalled();
  });

  it("warns a store entering Pharmacy that every product will be counted in stock", () => {
    renderCard("general");
    openAndChoose("Pharmacy");

    const dialog = screen.getByRole("dialog", { name: "Switch from General Store to Pharmacy?" });
    expect(within(dialog).getByText(/Every product is counted in stock/)).toBeTruthy();
  });

  it("opens on the current type again after a finished switch", () => {
    renderCard();
    openAndChoose("Grocery");
    fireEvent.click(screen.getByRole("button", { name: "Switch to Grocery" }));
    fireEvent.click(screen.getByRole("button", { name: "Change business type" }));

    expect(option("Pharmacy").getAttribute("aria-pressed")).toBe("true");
    expect(continueButton().disabled).toBe(true);
  });
});
