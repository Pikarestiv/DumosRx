import { describe, it, expect } from "vitest";
import {
  buildIdentityKey,
  computeNearKey,
  findNearSuggestion,
  matchProduct,
} from "@/lib/product-import/product-identity";
import type { ProductIndexEntry } from "@/lib/product-import/types";

function entry(overrides: Partial<ProductIndexEntry> & { id: string; name: string }): ProductIndexEntry {
  const categoryName = overrides.categoryName ?? null;
  const strength = overrides.strength ?? null;
  return {
    id: overrides.id,
    name: overrides.name,
    nameKey: overrides.name.trim().replace(/\s+/g, " ").toLowerCase(),
    categoryId: categoryName ? `cat-${categoryName}` : null,
    categoryName,
    categoryKey: categoryName ? categoryName.trim().replace(/\s+/g, " ").toLowerCase() : null,
    strengthKey: strength ? strength.trim().replace(/\s+/g, " ").toLowerCase() : null,
    barcode: overrides.barcode ?? null,
    nearKey: computeNearKey(overrides.name),
    sellingPrice: overrides.sellingPrice ?? 100,
    reorderLevel: 10,
    showOnline: 1,
    strength,
    currentStock: 0,
    activeBatchCount: 0,
    activeBatchCostPrice: null,
    source: overrides.source ?? "existing",
  };
}

describe("product identity matcher", () => {
  it("matches by barcode first, and conflicts when barcode and name point to different products", () => {
    const index = [
      entry({ id: "p1", name: "Panadol", barcode: "111" }),
      entry({ id: "p2", name: "Amoxil", barcode: "222" }),
    ];

    expect(matchProduct(buildIdentityKey({ name: "Panadol Extra", barcode: "111" }), index)).toEqual({
      kind: "match",
      id: "p1",
    });

    const conflict = matchProduct(buildIdentityKey({ name: "Amoxil", barcode: "111" }), index);
    expect(conflict.kind).toBe("conflict");
  });

  it("conflicts when several catalog products share the same barcode", () => {
    const index = [
      entry({ id: "p1", name: "Item A", barcode: "999" }),
      entry({ id: "p2", name: "Item B", barcode: "999" }),
    ];
    expect(matchProduct(buildIdentityKey({ name: "Item A", barcode: "999" }), index).kind).toBe("conflict");
  });

  it("treats null category or null strength as compatible wildcards, and different non-blank values as distinct", () => {
    const index = [
      entry({ id: "p-null", name: "Panadol", categoryName: null, strength: null }),
      entry({ id: "p-otc", name: "Ibuprofen", categoryName: "OTC", strength: "200mg" }),
    ];

    expect(matchProduct(buildIdentityKey({ name: "Panadol", category: "Analgesics" }), index)).toEqual({
      kind: "match",
      id: "p-null",
    });

    expect(matchProduct(buildIdentityKey({ name: "Ibuprofen", category: "OTC" }), index)).toEqual({
      kind: "match",
      id: "p-otc",
    });

    expect(matchProduct(buildIdentityKey({ name: "Ibuprofen", category: "Prescription", strength: "200mg" }), index)).toEqual({
      kind: "new",
    });

    expect(matchProduct(buildIdentityKey({ name: "Ibuprofen", category: "OTC", strength: "400mg" }), index)).toEqual({
      kind: "new",
    });
  });

  it("narrows ambiguous name matches by non-null attributes and conflicts when still ambiguous", () => {
    const index = [
      entry({ id: "p1", name: "Amoxil", categoryName: "Antibiotics", strength: "250mg" }),
      entry({ id: "p2", name: "Amoxil", categoryName: "Antibiotics", strength: "500mg" }),
    ];

    expect(matchProduct(buildIdentityKey({ name: "Amoxil", category: "Antibiotics", strength: "500mg" }), index)).toEqual({
      kind: "match",
      id: "p2",
    });

    const ambiguous = matchProduct(buildIdentityKey({ name: "Amoxil", category: "Antibiotics" }), index);
    expect(ambiguous.kind).toBe("conflict");
  });

  it("conflicts instead of overwriting when matched entry has a different barcode", () => {
    const index = [entry({ id: "p1", name: "Zolat", barcode: "12345" })];
    const res = matchProduct(buildIdentityKey({ name: "Zolat", barcode: "99999" }), index);
    expect(res).toEqual({ kind: "conflict", reason: "barcode differs", candidateIds: ["p1"] });
  });

  it("detects near-duplicates without auto-merging", () => {
    const index = [entry({ id: "p1", name: "Fair and White Lotion 250ml" })];
    const key = buildIdentityKey({ name: "FAIR & WHITE LOTION 250ML" });
    expect(matchProduct(key, index)).toEqual({ kind: "new" });
    expect(findNearSuggestion(key, index)).toEqual({ id: "p1", name: "Fair and White Lotion 250ml" });
  });
});
