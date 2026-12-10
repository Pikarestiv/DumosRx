import { describe, expect, it } from "vitest";

import { categoryIcon, categoryTint, correctCategoryName } from "@/lib/storefront-categories";
import { isPriceOnRequest, stockHint, whatsappLink } from "@/lib/storefront-product";

describe("storefront stock hint", () => {
  it("says in stock above the low-stock threshold and how many are left at or below it", () => {
    expect(stockHint({ stock_quantity: 6 })).toEqual({ kind: "in" });
    expect(stockHint({ stock_quantity: 5 })).toEqual({ kind: "low", left: 5 });
    expect(stockHint({ stock_quantity: 3 })).toEqual({ kind: "low", left: 3 });
  });

  it("says out of stock at zero or below, and never reports a fraction as nothing left", () => {
    expect(stockHint({ stock_quantity: 0 })).toEqual({ kind: "out" });
    expect(stockHint({ stock_quantity: -2 })).toEqual({ kind: "out" });
    expect(stockHint({ stock_quantity: 0.5 })).toEqual({ kind: "low", left: 1 });
  });

  it("falls back to the boolean flag for an API that predates the quantity, and says nothing without either", () => {
    expect(stockHint({ in_stock: true })).toEqual({ kind: "in" });
    expect(stockHint({ in_stock: false })).toEqual({ kind: "out" });
    expect(stockHint({})).toEqual({ kind: "unknown" });
  });

  it("reads an item marked unavailable as out whatever its stock, and an untracked item without a quantity from the flag", () => {
    expect(stockHint({ is_available: false, stock_quantity: 10 })).toEqual({ kind: "out" });
    expect(stockHint({ is_available: false, in_stock: true })).toEqual({ kind: "out" });
    expect(stockHint({ is_available: true, in_stock: true })).toEqual({ kind: "in" });
    expect(stockHint({ stock_quantity: 10 })).toEqual({ kind: "in" });
  });
});

describe("storefront price on request", () => {
  it.each([0, "0", "0.00", -5, null, undefined, "", "abc", NaN])("treats %s as no price", (price) => {
    expect(isPriceOnRequest(price)).toBe(true);
  });

  it.each([1500, "1500.00", 0.5])("treats %s as a real price", (price) => {
    expect(isPriceOnRequest(price)).toBe(false);
  });
});

describe("storefront whatsapp link", () => {
  it("keeps only the digits of the number and encodes the message", () => {
    expect(whatsappLink("+237 6 00 00 00 00", "Hi, how much is Face Cream?")).toBe(
      "https://wa.me/237600000000?text=Hi%2C%20how%20much%20is%20Face%20Cream%3F",
    );
  });

  it("is absent when there is no usable number", () => {
    expect(whatsappLink(null)).toBeNull();
    expect(whatsappLink("")).toBeNull();
    expect(whatsappLink("call me")).toBeNull();
  });
});

describe("storefront category tiles", () => {
  it.each([
    ["Éclairage", "lighting"],
    ["Light Bulbs", "lighting"],
    ["Protection électrique", "electrical"],
    ["Circuit breakers", "electrical"],
    ["Pills & Supplements", "pill"],
    ["Nasal Sprays", "spray"],
    ["Face Creams", "jar"],
    ["Serums", "droplet"],
    ["Outillage", "tools"],
    ["Provisions", "basket"],
    ["perfume", "perfume"],
    ["Body Wash", "bath"],
    ["bar soap", "bath"],
    ["body lotion", "jar"],
    ["body spray", "spray"],
    ["face wipes", "wipes"],
    ["pasta", "grain"],
    ["tomato pastes", "sauce"],
    ["tea bags", "drink"],
    ["wine", "wine"],
    ["sweet", "sweet"],
    ["busicuit", "biscuit"],
    ["machine", "device"],
    ["humidifiers and diffusers", "air"],
  ])("gives %s the %s icon", (name, icon) => {
    expect(categoryIcon(name)).toBe(icon);
  });

  it("refines the icon by product name inside the same family only", () => {
    expect(categoryIcon("drugs", "10ml Syringe")).toBe("syringe");
    expect(categoryIcon("drugs", "Amoxil Capsules")).toBe("pill");
    expect(categoryIcon("cosmetics", "2 Black Avocado Relaxer")).toBe("hair");
    expect(categoryIcon("toiletries", "2 Sure Liquid Wash")).toBe("bath");
    expect(categoryIcon("provision", "Divella Spaghetti")).toBe("grain");
    expect(categoryIcon("body lotion", "Amanda Carrot")).toBe("jar");
    expect(categoryIcon("bar soap", "Asantee Carrot Bar Soap")).toBe("bath");
    expect(categoryIcon("machine", "Aneroid Sphygomanometer")).toBe("device");
    expect(categoryIcon("Tools", "Spaghetti Wrench")).toBe("tools");
  });

  it("does not mistake words that merely contain a keyword for it", () => {
    expect(categoryIcon("Sun protection")).toBe("box");
    expect(categoryIcon("Skin lightening")).toBe("box");
  });

  it("uses the neutral box rather than guess when no keyword matches", () => {
    expect(categoryIcon("Boîtes & raccords")).toBe("box");
    expect(categoryIcon("")).toBe("box");
  });

  it("always gives a category the same tint, whatever its casing, and varies tints across categories", () => {
    expect(categoryTint("Lighting")).toBe(categoryTint("  lighting "));
    const tints = new Set(["Lighting", "Tools", "Provisions", "Serums", "Creams", "Drugs", "Sprays"].map(categoryTint));
    expect(tints.size).toBeGreaterThan(2);
  });

  it("fixes known typos from the seed data without touching other words", () => {
    expect(correctCategoryName("busicuit")).toBe("biscuit");
    expect(correctCategoryName("Busicuit Sweets")).toBe("Biscuit Sweets");
    expect(correctCategoryName("Lighting")).toBe("Lighting");
  });
});
