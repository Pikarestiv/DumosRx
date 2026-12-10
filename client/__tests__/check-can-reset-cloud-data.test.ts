import { describe, it, expect } from "vitest";
import { checkCanResetCloudData } from "@/lib/context/auth-context";

describe("checkCanResetCloudData", () => {
  it("allows only the account owner and super_admin", () => {
    expect(checkCanResetCloudData("store_owner")).toBe(true);
    expect(checkCanResetCloudData("super_admin")).toBe(true);
  });

  it("refuses the Admin role and every other staff role", () => {
    for (const role of ["admin", "manager", "sales_staff", "specialist", "auditor"]) {
      expect(checkCanResetCloudData(role)).toBe(false);
    }
  });

  it("returns false for a missing role", () => {
    expect(checkCanResetCloudData(undefined)).toBe(false);
    expect(checkCanResetCloudData("")).toBe(false);
  });
});
