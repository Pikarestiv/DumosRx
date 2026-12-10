import { describe, expect, it } from "vitest";
import { describeStoreTypeSwitch } from "@/lib/store-type-switch";

const KEPT = "Nothing is deleted. Your products, sales, customers and reports stay.";

describe("what a business type switch changes", () => {
  it("leaving Pharmacy names the menu, stock, licence and label changes", () => {
    expect(describeStoreTypeSwitch("pharmacy", "supermarket")).toEqual([
      'Labels change: "Category" becomes "Aisle/Category" and "NAFDAC Number" becomes "Reg. Number".',
      "Prescriptions leaves the menu. Saved prescriptions are kept.",
      "Products with no stock on hand can be switched to Not counted.",
      "The PCN licence and retail-suggestion settings are hidden. Your licence number stays saved.",
      KEPT,
    ]);
  });

  it("entering Pharmacy says every product must be counted in stock", () => {
    const lines = describeStoreTypeSwitch("general", "pharmacy");
    expect(lines).toContain("Prescriptions appears in the menu.");
    expect(lines).toContain(
      "Every product is counted in stock. A Not counted product goes back to being counted the next time it is saved.",
    );
    expect(lines).toContain("Your PCN premises licence number joins the profile checklist.");
    expect(lines.at(-1)).toBe(KEPT);
  });

  it("entering Restaurant names the menu words and add-ons", () => {
    expect(describeStoreTypeSwitch("general", "restaurant")).toEqual([
      'Labels change: "Products" becomes "Menu items" and "Category" becomes "Menu section".',
      "Menu items can have add-ons, offered at checkout. New menu items start as Made fresh.",
      KEPT,
    ]);
  });

  it("leaving Restaurant says add-ons stop", () => {
    expect(describeStoreTypeSwitch("restaurant", "general")).toContain(
      "Add-ons stop showing at checkout. An item marked as an add-on loses that mark the next time it is saved.",
    );
  });

  it("between two types with the same words and modules only promises the data is kept", () => {
    expect(describeStoreTypeSwitch("hardware", "beauty")).toEqual([KEPT]);
  });

  it("never claims the change reaches other branches", () => {
    const all = describeStoreTypeSwitch("pharmacy", "restaurant").join(" ");
    expect(all).not.toMatch(/branch|everyone in your business/i);
  });
});
