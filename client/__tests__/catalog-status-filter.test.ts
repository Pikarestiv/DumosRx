import { describe, it, expect } from "vitest";
import { catalogStatusLabel, matchesCatalogStatus } from "@/components/products/catalog-status";
import type { Product } from "@/components/products/types";

const product = (fields: Partial<Product>): Product =>
  ({ id: "p1", name: "Panadol", status: "active", stockQuantity: 50, reorderLevel: 10, ...fields }) as Product;

const context = (owed: [string, number][] = [], duplicates: string[] = [], expired: string[] = []) => ({
  owedByProduct: new Map(owed),
  duplicateIds: new Set(duplicates),
  attention: { expired: new Set(expired), expiring: new Set<string>(), outOfStock: new Set<string>(), lowStock: new Set<string>(), overStock: new Set<string>() },
});

const counts = { owed: 0, duplicates: 0, missingExpiry: 0, expired: 0, expiring: 0, soldOutOfStock: 0, soldLowStock: 0, overStock: 0 };

describe("matchesCatalogStatus", () => {
  it("shows everything for all", () => {
    expect(matchesCatalogStatus(product({}), "all", context())).toBe(true);
  });

  it("includes only flagged products for possible_duplicates", () => {
    expect(matchesCatalogStatus(product({ id: "a" }), "possible_duplicates", context([], ["a"]))).toBe(true);
    expect(matchesCatalogStatus(product({ id: "b" }), "possible_duplicates", context([], ["a"]))).toBe(false);
  });

  it("includes low stock at or below the reorder level", () => {
    expect(matchesCatalogStatus(product({ stockQuantity: 10 }), "low_stock", context())).toBe(true);
    expect(matchesCatalogStatus(product({ stockQuantity: 11 }), "low_stock", context())).toBe(false);
  });

  it("includes stock owed only when something is owed", () => {
    expect(matchesCatalogStatus(product({ id: "a" }), "stock_owed", context([["a", 3]]))).toBe(true);
    expect(matchesCatalogStatus(product({ id: "a" }), "stock_owed", context())).toBe(false);
  });

  it("includes expired products only from the shared expired set, whatever the earliest batch date says", () => {
    expect(matchesCatalogStatus(product({ id: "a" }), "expired", context([], [], ["a"]))).toBe(true);
    expect(matchesCatalogStatus(product({ id: "b", status: "expired", expiryDate: "2020-01-01" }), "expired", context([], [], ["a"]))).toBe(false);
  });

  it("still matches a stock-based display status such as out of stock", () => {
    expect(matchesCatalogStatus(product({ status: "out_of_stock" }), "out_of_stock", context())).toBe(true);
    expect(matchesCatalogStatus(product({}), "out_of_stock", context())).toBe(false);
  });

  it("includes missing expiry only for a product with at least one stocked batch that has no expiry date", () => {
    expect(matchesCatalogStatus(product({ missingExpiryBatches: 2 }), "missing_expiry", context())).toBe(true);
    expect(matchesCatalogStatus(product({ missingExpiryBatches: 0 }), "missing_expiry", context())).toBe(false);
    expect(matchesCatalogStatus(product({}), "missing_expiry", context())).toBe(false);
  });

  it("labels the missing expiry filter with how many products it will show", () => {
    expect(catalogStatusLabel("missing_expiry", { ...counts, missingExpiry: 7 })).toBe("Missing Expiry (7)");
  });

  it("labels the sold-recently stock filters with how many products they will show", () => {
    expect(catalogStatusLabel("sold_out_of_stock", { ...counts, soldOutOfStock: 4 })).toBe("Out of Stock, Sold in 30 Days (4)");
    expect(catalogStatusLabel("sold_low_stock", { ...counts, soldLowStock: 2 })).toBe("Low Stock, Sold in 30 Days (2)");
  });
});
