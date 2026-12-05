import { describe, it, expect } from "vitest";
import { saleLineLabel, resolveSaleLineName } from "@/lib/utils/sale-line-label";

describe("saleLineLabel", () => {
  it("appends the size with an en dash outside pharmacies", () => {
    expect(saleLineLabel("chicken pizza", "Medium", "restaurant")).toBe("chicken pizza – Medium");
    expect(saleLineLabel("work boots", " 42 ", "fashion")).toBe("work boots – 42");
  });

  it("never appends the strength in a pharmacy", () => {
    expect(saleLineLabel("paracetamol", "500mg", "pharmacy")).toBe("paracetamol");
  });

  it.each(["", "  ", null, undefined])("leaves the name bare for a blank size (%j)", (size) => {
    expect(saleLineLabel("chicken pizza", size, "restaurant")).toBe("chicken pizza");
  });
});

describe("resolveSaleLineName", () => {
  it("prefers the snapshot over the live name and size", () => {
    expect(
      resolveSaleLineName(
        { snapshot_name: "chicken pizza – Medium", live_name: "pepperoni", live_strength: "Large" },
        "restaurant",
      ),
    ).toBe("chicken pizza – Medium");
  });

  it("falls back to the live name and size when the snapshot is missing", () => {
    const row = { snapshot_name: null, live_name: "pepperoni", live_strength: "Large" };
    expect(resolveSaleLineName(row, "restaurant")).toBe("pepperoni – Large");
    expect(resolveSaleLineName(row, "pharmacy")).toBe("pepperoni");
  });

  it("names a line with neither snapshot nor product Unknown Item", () => {
    expect(resolveSaleLineName({ snapshot_name: null, live_name: null, live_strength: null }, "general")).toBe(
      "Unknown Item",
    );
  });
});

describe("cartToReceiptTransaction", () => {
  const line = {
    id: "p1", name: "chicken pizza", generic_name: "", strength: "Medium", unit_price: 4500,
    original_unit_price: 4500, stock: 5, quantity: 1, subtotal: 4500,
  };

  it("names a cart line with its size outside pharmacies and bare in a pharmacy", async () => {
    const { cartToReceiptTransaction } = await import("@/components/pos/cart-to-receipt-transaction");

    expect(cartToReceiptTransaction([line], 4500, 0, 0, 4500, null, "Ada", "restaurant").items[0].name).toBe(
      "chicken pizza – Medium",
    );
    expect(cartToReceiptTransaction([line], 4500, 0, 0, 4500, null, "Ada", "pharmacy").items[0].name).toBe(
      "chicken pizza",
    );
  });
});
