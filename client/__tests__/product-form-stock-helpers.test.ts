import { describe, it, expect } from "vitest";
import { perBulkLabel, profitPerSale, unitPlural } from "@/components/products/add-product-form-state";

describe("profitPerSale", () => {
  it("returns profit and rounded margin for a priced item with a cost", () => {
    expect(profitPerSale(2500, 1100)).toEqual({ profit: 1400, marginPct: 56 });
  });

  it("treats an explicit zero cost as all profit", () => {
    expect(profitPerSale(2500, 0)).toEqual({ profit: 2500, marginPct: 100 });
  });

  it("reports a loss when the cost is above the price", () => {
    expect(profitPerSale(1000, 1500)).toEqual({ profit: -500, marginPct: -50 });
  });

  it.each([
    ["blank cost", 2500, null],
    ["undefined cost", 2500, undefined],
    ["non-numeric cost", 2500, Number.NaN],
    ["infinite cost", 2500, Number.POSITIVE_INFINITY],
    ["zero price", 0, 500],
    ["non-numeric price", Number.NaN, 500],
  ])("returns null for %s", (_label, price, cost) => {
    expect(profitPerSale(price, cost)).toBeNull();
  });
});

describe("unit labels", () => {
  it.each([
    ["Bottle", "bottles"],
    ["Box", "boxes"],
    ["Battery", "batteries"],
    ["Pcs", "pcs"],
    ["  Crate ", "crates"],
    ["", "units"],
  ])("pluralises %j as %j", (unit, plural) => {
    expect(unitPlural(unit)).toBe(plural);
  });

  it("names the pack size after both units", () => {
    expect(perBulkLabel("Bottle", "Crate")).toBe("Bottles per crate");
  });

  it("falls back to Units and bulk when either unit is blank", () => {
    expect(perBulkLabel("", "")).toBe("Units per bulk");
    expect(perBulkLabel("Tablet", "")).toBe("Tablets per bulk");
    expect(perBulkLabel("", "Carton")).toBe("Units per carton");
  });
});
