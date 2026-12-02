import { describe, it, expect } from "vitest";
import { expiryWarningDays } from "@/lib/utils/expiry-warning-days";

describe("expiryWarningDays", () => {
  it("falls back to 90 days when the store has no profile or no setting", () => {
    expect(expiryWarningDays(null)).toBe(90);
    expect(expiryWarningDays(undefined)).toBe(90);
    expect(expiryWarningDays({})).toBe(90);
    expect(expiryWarningDays({ expiry_warning_days: null })).toBe(90);
  });

  it("uses the store's own window, including 0 for no early warning, like the server", () => {
    expect(expiryWarningDays({ expiry_warning_days: 30 })).toBe(30);
    expect(expiryWarningDays({ expiry_warning_days: 0 })).toBe(0);
  });
});
