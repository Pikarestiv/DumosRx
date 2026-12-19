import { describe, it, expect } from "vitest";
import {
  resolveScan,
  findScanMatches,
  diffScanAdd,
  undoScanAdd,
  isLineAtStockLimit,
  resolveProductForCart,
  type ScanCartChange,
} from "@/lib/pos/scan-pipeline";
import type { POSProduct } from "@/lib/types/product";
import type { CartItem } from "@/lib/hooks/use-pos-cart";

function product(overrides: Partial<POSProduct> = {}): POSProduct {
  return {
    id: "p1",
    name: "Panadol",
    generic_name: "",
    strength: "",
    unit_price: 350,
    stock: 5,
    barcode: "6151100000014",
    ...overrides,
  };
}

function line(overrides: Partial<CartItem> = {}): CartItem {
  return {
    ...product(),
    stock: 5,
    quantity: 1,
    subtotal: 350,
    original_unit_price: 350,
    ...overrides,
  } as CartItem;
}

describe("resolveScan", () => {
  it("treats empty and whitespace-only codes as nothing to do", () => {
    expect(resolveScan("", [product()], [], false).kind).toBe("empty");
    expect(resolveScan("   ", [product()], [], false).kind).toBe("empty");
  });

  it("reports an unknown code with the trimmed value", () => {
    const outcome = resolveScan("  999  ", [product()], [], false);
    expect(outcome).toEqual({ kind: "unknown", code: "999" });
  });

  it("matches on the trimmed barcode without stripping letters", () => {
    const code128 = product({ id: "c", barcode: "AB-12x9" });
    const outcome = resolveScan(" ab-12X9\n", [product(), code128], [], false);
    expect(outcome.kind).toBe("match");
    if (outcome.kind === "match") expect(outcome.product.id).toBe("c");
  });

  it("matches a GS1 DataMatrix payload through its embedded GTIN and lot", () => {
    const byLot = product({ id: "lot", barcode: undefined, batch_number: "LOT42" });
    const outcome = resolveScan("010950110153000317271130" + "10LOT42\x1d21SN1", [byLot], [], false);
    expect(outcome.kind).toBe("match");
  });

  it("returns every product sharing the barcode as multiple matches", () => {
    const twin = product({ id: "p2", name: "Panadol Extra" });
    const outcome = resolveScan("6151100000014", [product(), twin], [], false);
    expect(outcome.kind).toBe("multiple_matches");
    if (outcome.kind === "multiple_matches") {
      expect(outcome.matches.map((m) => m.id)).toEqual(["p1", "p2"]);
    }
  });

  it("refuses an add-on product on its own", () => {
    const addon = product({ is_addon: true });
    expect(resolveScan("6151100000014", [addon], [], false).kind).toBe("addon_only");
  });

  it("reports out of stock when a tracked product has none and is not in the cart", () => {
    const outcome = resolveScan("6151100000014", [product({ stock: 0 })], [], false);
    expect(outcome.kind).toBe("out_of_stock");
  });

  it("reports insufficient stock once the cart already holds every unit", () => {
    const outcome = resolveScan(
      "6151100000014",
      [product({ stock: 2 })],
      [line({ quantity: 2, subtotal: 700 })],
      false,
    );
    expect(outcome).toMatchObject({ kind: "insufficient_stock", available: 2 });
  });

  it("allows the add when the store sells without stock", () => {
    const outcome = resolveScan("6151100000014", [product({ stock: 0 })], [], true);
    expect(outcome.kind).toBe("match");
  });

  it("allows untracked products regardless of stock", () => {
    const outcome = resolveScan(
      "6151100000014",
      [product({ stock: 0, track_stock: false })],
      [],
      false,
    );
    expect(outcome.kind).toBe("match");
  });

  it("lets a zero-stock product through when it is already spot-sourced in the cart", () => {
    const outcome = resolveScan(
      "6151100000014",
      [product({ stock: 0 })],
      [line({ is_spot_sourced: true })],
      false,
    );
    expect(outcome.kind).toBe("match");
  });

  it("ignores products without a barcode or batch number", () => {
    const bare = product({ barcode: undefined, batch_number: undefined });
    expect(findScanMatches("6151100000014", [bare])).toEqual([]);
  });
});

describe("diffScanAdd and undoScanAdd", () => {
  it("records a new line and undo removes it", () => {
    const after = [line()];
    const change = diffScanAdd([], after);
    expect(change).toEqual({ lineId: "p1", delta: 1, quantity: 1 });
    expect(undoScanAdd(after, change as ScanCartChange)).toEqual([]);
  });

  it("records an increment and undo takes back only that unit", () => {
    const before = [line({ quantity: 2, subtotal: 700 })];
    const after = [line({ quantity: 3, subtotal: 1050 })];
    const change = diffScanAdd(before, after);
    expect(change).toEqual({ lineId: "p1", delta: 1, quantity: 3 });

    const cashierBumpedItLater = [line({ quantity: 5, subtotal: 1750 })];
    const undone = undoScanAdd(cashierBumpedItLater, change as ScanCartChange);
    expect(undone[0].quantity).toBe(4);
    expect(undone[0].subtotal).toBe(1400);
  });

  it("returns null when nothing grew", () => {
    const cart = [line()];
    expect(diffScanAdd(cart, cart)).toBeNull();
  });

  it("leaves the cart alone when the line is already gone", () => {
    const other = line({ id: "p9" });
    expect(undoScanAdd([other], { lineId: "p1", delta: 1, quantity: 1 })).toEqual([other]);
  });
});

describe("isLineAtStockLimit", () => {
  it("is true once the product's tracked demand reaches its stock", () => {
    const cart = [line({ quantity: 5, subtotal: 1750 })];
    expect(isLineAtStockLimit(cart[0], cart, [product({ stock: 5 })], false)).toBe(true);
  });

  it("is false below stock, for untracked products, spot-sourced lines and sell-without-stock", () => {
    const below = [line({ quantity: 4 })];
    expect(isLineAtStockLimit(below[0], below, [product()], false)).toBe(false);

    const full = [line({ quantity: 5 })];
    expect(isLineAtStockLimit(full[0], full, [product({ track_stock: false })], false)).toBe(false);
    expect(isLineAtStockLimit(full[0], full, [product()], true)).toBe(false);

    const spot = [line({ quantity: 5, is_spot_sourced: true })];
    expect(isLineAtStockLimit(spot[0], spot, [product()], false)).toBe(false);
  });
});

describe("resolveProductForCart", () => {
  it("applies the same add-on and stock rules to a product picked by hand", () => {
    expect(resolveProductForCart(product({ is_addon: true }), "x", [], false).kind).toBe("addon_only");
    expect(resolveProductForCart(product({ stock: 0 }), "x", [], false).kind).toBe("out_of_stock");
    expect(resolveProductForCart(product({ stock: 1 }), "x", [line()], false)).toMatchObject({
      kind: "insufficient_stock",
      available: 1,
    });
    expect(resolveProductForCart(product(), "x", [], false)).toMatchObject({ kind: "match", code: "x" });
  });
});
