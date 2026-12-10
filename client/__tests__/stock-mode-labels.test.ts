import { describe, expect, it } from "vitest";
import { terminology } from "@/lib/context/store-terminology";
import { STORE_TYPES } from "@/lib/constants/store-types";

describe("stock mode labels by business type", () => {
  it.each([
    ["fashion", "Ready-made", "Made to order"],
    ["restaurant", "Packaged or bottled", "Made fresh"],
    ["pharmacy", "Counted in stock", "Not counted"],
    ["supermarket", "Counted in stock", "Not counted"],
    ["grocery", "Counted in stock", "Not counted"],
    ["hardware", "Counted in stock", "Not counted"],
  ] as const)("%s counts as %s and does not count as %s", (type, counted, notCounted) => {
    expect(terminology(type).stock_counted).toBe(counted);
    expect(terminology(type).stock_not_counted).toBe(notCounted);
  });

  it("every business type has labels and the same helper text", () => {
    for (const { value } of STORE_TYPES) {
      const terms = terminology(value);
      expect(terms.stock_counted, value).toBeTruthy();
      expect(terms.stock_not_counted, value).toBeTruthy();
      expect(terms.stock_counted_hint).toBe("Quantity goes down when you sell it.");
      expect(terms.stock_not_counted_hint).toBe("No quantity is kept. You can still mark it sold out.");
    }
  });
});
