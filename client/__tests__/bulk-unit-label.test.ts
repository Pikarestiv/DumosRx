import { describe, it, expect } from "vitest";
import { bulkUnitLabel } from "@/lib/utils/bulk-unit-label";

describe("bulkUnitLabel", () => {
  it("keeps a real unit", () => {
    expect(bulkUnitLabel("Carton")).toBe("Carton");
  });

  it("falls back to Unit for a missing, empty or blank unit", () => {
    expect(bulkUnitLabel(undefined)).toBe("Unit");
    expect(bulkUnitLabel(null)).toBe("Unit");
    expect(bulkUnitLabel("")).toBe("Unit");
    expect(bulkUnitLabel("   ")).toBe("Unit");
  });
});
