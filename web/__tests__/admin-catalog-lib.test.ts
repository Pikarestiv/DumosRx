import { describe, it, expect } from "vitest";
import { buildMatchDecision } from "@/lib/catalog-decisions";
import { CATEGORIES, catalogEditError, choiceOptions, initialFieldValue } from "@/lib/catalog-edit";
import { match } from "./helpers/admin-catalog";

describe("catalog edit helpers", () => {
  it("never offers the Uncategorised placeholder as a category and maps it to empty", () => {
    expect(CATEGORIES).not.toContain("Uncategorised");
    expect(initialFieldValue("category", "Uncategorised")).toBe("");
    expect(initialFieldValue("category", "Analgesics")).toBe("Analgesics");
    expect(initialFieldValue("strength", "Uncategorised")).toBe("Uncategorised");
    expect(initialFieldValue("strength", null)).toBe("");
  });

  it("rejects clearing a field and saving the placeholder as a category", () => {
    expect(catalogEditError("category", "Uncategorised", "")).toBe("Choose a real category.");
    expect(catalogEditError("generic_name", "  ", "Paracetamol")).toBe("Ingredient can't be empty.");
    expect(catalogEditError("generic_name", "", "")).toBeNull();
    expect(catalogEditError("category", "Analgesics", "")).toBeNull();
  });

  it("keeps a current value that is not in the list as the first choice", () => {
    expect(choiceOptions("dosage_form", "Pessary")[0]).toBe("Pessary");
    expect(choiceOptions("dosage_form", "Tablet")).not.toContain("Pessary");
    expect(choiceOptions("category", "")).toEqual(CATEGORIES);
    expect(choiceOptions("strength", "5mg")).toEqual([]);
  });
});

describe("buildMatchDecision", () => {
  const row = match();
  const observation = { store_id: row.store_id, store_product_id: row.store_product_id };

  it("builds the exact payload per kind", () => {
    expect(buildMatchDecision("same", row, "var-1")).toEqual({ type: "same", observation, variant_id: "var-1" });
    expect(buildMatchDecision("different", row, "var-1")).toEqual({ type: "different", a: { observation }, b: { variant_id: "var-1" } });
    expect(buildMatchDecision("ignore", row, null)).toEqual({ type: "ignore", observation });
  });

  it("throws instead of posting an ignore when same or different has no variant", () => {
    expect(() => buildMatchDecision("same", row, null)).toThrow();
    expect(() => buildMatchDecision("different", row, null)).toThrow();
  });
});
