import { describe, expect, it } from "vitest";
import {
  getBusinessProfileCompleteness,
  describeMissingProfileItems,
} from "@/lib/business-profile-completeness";

const full = {
  name: "Ada Pharmacy",
  logo_url: "data:image/png;base64,AAA",
  address: "1 Marina, Lagos",
  phone: "+2348030000000",
  email: "hello@ada.ng",
  registration_number: "RC1234567",
  tax_number: "12345678-0001",
  pcn_license: "PCN/PREM/12345",
};

describe("business profile completeness", () => {
  it("counts all eight items for a complete pharmacy", () => {
    const result = getBusinessProfileCompleteness(full, "pharmacy");
    expect(result.total).toBe(8);
    expect(result.completed).toBe(8);
    expect(result.percentage).toBe(100);
    expect(result.missing).toEqual([]);
  });

  it("counts none for an empty pharmacy profile and lists every item in order", () => {
    const result = getBusinessProfileCompleteness({}, "pharmacy");
    expect(result.completed).toBe(0);
    expect(result.percentage).toBe(0);
    expect(result.missing.map((i) => i.key)).toEqual([
      "name",
      "logo_url",
      "address",
      "phone",
      "email",
      "registration_number",
      "tax_number",
      "pcn_license",
    ]);
  });

  it("matches the mockup when only the business name is filled: 1 of 8, 13%", () => {
    const result = getBusinessProfileCompleteness({ name: "DumosRx Test Pharmacy 2" }, "pharmacy");
    expect(result.completed).toBe(1);
    expect(result.total).toBe(8);
    expect(result.percentage).toBe(13);
    expect(result.missing[0].key).toBe("logo_url");
  });

  it("treats whitespace, null and undefined as missing", () => {
    const result = getBusinessProfileCompleteness(
      { name: "   ", address: null, phone: undefined, email: "" },
      "pharmacy",
    );
    expect(result.completed).toBe(0);
  });

  it("leaves the PCN licence out for stores that are not pharmacies", () => {
    const { pcn_license: _pcn, ...rest } = full;
    const result = getBusinessProfileCompleteness(rest, "retail");
    expect(result.total).toBe(7);
    expect(result.completed).toBe(7);
    expect(result.percentage).toBe(100);
    expect(result.items.some((i) => i.key === "pcn_license")).toBe(false);
  });

  it("points each item at the field the settings page focuses", () => {
    const result = getBusinessProfileCompleteness({}, "pharmacy");
    expect(Object.fromEntries(result.items.map((i) => [i.key, i.fieldId]))).toEqual({
      name: "store-name",
      logo_url: "business-logo",
      address: "address",
      phone: "phone",
      email: "email",
      registration_number: "registration-number",
      tax_number: "tax-number",
      pcn_license: "pcn",
    });
  });
});

describe("missing items sentence", () => {
  it("names a single missing item", () => {
    const { missing } = getBusinessProfileCompleteness({ ...full, email: "" }, "pharmacy");
    expect(describeMissingProfileItems(missing)).toBe(
      "Add your email so customers and regulators see the full picture.",
    );
  });

  it("joins several missing items with commas and a final 'and'", () => {
    const { missing } = getBusinessProfileCompleteness(
      { ...full, address: "", phone: "", registration_number: "" },
      "pharmacy",
    );
    expect(describeMissingProfileItems(missing)).toBe(
      "Add your address, phone number and business registration number so customers and regulators see the full picture.",
    );
  });

  it("returns an empty string when nothing is missing", () => {
    expect(describeMissingProfileItems([])).toBe("");
  });
});
