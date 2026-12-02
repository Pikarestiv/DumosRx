import { describe, it, expect } from "vitest";
import { expiryCountdown } from "@/lib/utils/expiry-countdown";

const now = new Date(2026, 11, 2, 15, 30);

describe("expiryCountdown", () => {
  it("returns null for an empty or unparseable date", () => {
    expect(expiryCountdown("", 90, now)).toBeNull();
    expect(expiryCountdown("not-a-date", 90, now)).toBeNull();
  });

  it("counts calendar days regardless of the time of day", () => {
    expect(expiryCountdown("2026-12-03", 90, now)?.text).toBe("in 1 day");
    expect(expiryCountdown("2027-01-16", 90, now)?.text).toBe("in 45 days");
  });

  it("says today for a same-day expiry and flags it urgent", () => {
    expect(expiryCountdown("2026-12-02", 90, now)).toMatchObject({ text: "today", urgent: true });
  });

  it("reports an elapsed date as expired and urgent", () => {
    expect(expiryCountdown("2026-11-29", 90, now)).toMatchObject({ text: "expired 3 days ago", urgent: true });
    expect(expiryCountdown("2026-12-01", 90, now)).toMatchObject({ text: "expired 1 day ago", urgent: true });
  });

  it("is urgent only up to and including the alert window", () => {
    expect(expiryCountdown("2027-03-02", 90, now)).toMatchObject({ text: "in 90 days", urgent: true });
    expect(expiryCountdown("2027-03-03", 90, now)).toMatchObject({ text: "in 91 days", urgent: false });
  });

  it("switches to months past 100 days", () => {
    expect(expiryCountdown("2027-06-02", 90, now)?.text).toBe("in 6 months");
  });

  it("explains the alert window to screen readers when urgent", () => {
    expect(expiryCountdown("2027-01-16", 90, now)?.description).toBe(
      "Expires in 45 days, within your 90-day expiry alert",
    );
    expect(expiryCountdown("2027-06-02", 90, now)?.description).toBe("Expires in 6 months");
  });
});
