import { describe, it, expect } from "vitest";
import { expiringFirstLine } from "@/lib/utils/needs-attention-text";

describe("expiringFirstLine", () => {
  it("names the first product to expire and its day as DD/MM/YYYY", () => {
    expect(expiringFirstLine("Amoxil 500mg", "2027-01-02")).toBe("First: Amoxil 500mg on 02/01/2027.");
  });

  it("gives nothing when the name or the date is missing or the date is not a date", () => {
    expect(expiringFirstLine(null, "2027-01-02")).toBeNull();
    expect(expiringFirstLine("", "2027-01-02")).toBeNull();
    expect(expiringFirstLine("Amoxil", null)).toBeNull();
    expect(expiringFirstLine("Amoxil", "not-a-date")).toBeNull();
  });
});
