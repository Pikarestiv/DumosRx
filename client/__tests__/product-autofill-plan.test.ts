import { describe, expect, it } from "vitest";
import { emptyProductForm, applyProductFormChange } from "@/components/products/add-product-form-state";
import { planAutofill, applyEntries } from "@/components/products/product-autofill";
import type { Product } from "@/components/products/types";

const greenbook = {
  name: "Zinnat Tablet",
  genericName: "Cefuroxime",
  strength: "500 mg",
  dosageForm: "Tablet",
  manufacturer: "GSK Nigeria",
  nafdacNumber: "04-9123",
  greenbookProductId: 101,
};

function form(overrides: Partial<Product> = {}): Product {
  return { ...emptyProductForm(undefined, "pharmacy"), ...overrides };
}

function apply(base: Product, entries: ReturnType<typeof planAutofill>["patch"]): Product {
  let next = base;
  applyEntries(entries, (field, value) => {
    next = applyProductFormChange(next, field, value);
  });
  return next;
}

describe("planAutofill", () => {
  it("fills every empty field and links the Greenbook id to the filled NAFDAC number", () => {
    const base = form();
    const after = apply(base, planAutofill(base, greenbook, { isPharmacy: true }).patch);
    expect(after).toMatchObject({ ...greenbook });
  });

  it("never overwrites a value the user already typed", () => {
    const base = form({ name: "My Zinnat", strength: "250mg", manufacturer: "Local Maker" });
    const after = apply(base, planAutofill(base, greenbook, { isPharmacy: true }).patch);
    expect(after.name).toBe("My Zinnat");
    expect(after.strength).toBe("250mg");
    expect(after.manufacturer).toBe("Local Maker");
    expect(after.genericName).toBe("Cefuroxime");
    expect(after.nafdacNumber).toBe("04-9123");
  });

  it("replaces only the field the search was typed into", () => {
    const base = form({ name: "049123", strength: "250mg" });
    const after = apply(base, planAutofill(base, greenbook, { isPharmacy: true, queryField: "name" }).patch);
    expect(after.name).toBe("Zinnat Tablet");
    expect(after.strength).toBe("250mg");
  });

  it("does not link a Greenbook id to a different NAFDAC number the user typed", () => {
    const base = form({ nafdacNumber: "B4-7788" });
    const after = apply(base, planAutofill(base, greenbook, { isPharmacy: true }).patch);
    expect(after.nafdacNumber).toBe("B4-7788");
    expect(after.greenbookProductId).toBeNull();
  });

  it("skips generic name and dosage form outside pharmacies", () => {
    const base = form();
    const after = apply(base, planAutofill(base, greenbook, { isPharmacy: false }).patch);
    expect(after.genericName).toBe("");
    expect(after.dosageForm).toBe("");
    expect(after.manufacturer).toBe("GSK Nigeria");
  });

  it("returns an empty plan when there is nothing left to fill", () => {
    const base = form({ ...greenbook });
    expect(planAutofill(base, greenbook, { isPharmacy: true }).patch).toEqual([]);
  });

  it("restores every field exactly as it was before the pick", () => {
    const base = form({ name: "049123", category: "Antibiotics", greenbookProductId: null });
    const plan = planAutofill(base, { ...greenbook, barcode: "4006381333931", category: "Drugs" }, {
      isPharmacy: true,
      queryField: "name",
    });
    const filled = apply(base, plan.patch);
    expect(filled.barcode).toBe("4006381333931");
    expect(apply(filled, plan.previous)).toEqual(base);
  });

  it("never links a Greenbook id when neither the form nor the candidate has a NAFDAC number", () => {
    const base = form();
    const after = apply(base, planAutofill(base, { ...greenbook, nafdacNumber: undefined }, { isPharmacy: true }).patch);
    expect(after.name).toBe("Zinnat Tablet");
    expect(after.greenbookProductId).toBeNull();
  });

  it("drops the Greenbook link once the NAFDAC number is edited after a pick", () => {
    const base = form();
    const picked = apply(base, planAutofill(base, greenbook, { isPharmacy: true }).patch);
    expect(picked.greenbookProductId).toBe(101);
    expect(applyProductFormChange(picked, "nafdacNumber", "04-91234").greenbookProductId).toBeNull();
  });
});
