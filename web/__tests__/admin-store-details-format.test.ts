import { describe, it, expect } from "vitest";
import { currencyLabel, paymentSentence, showsPcnLicence, timezoneLabel } from "@/lib/admin/store-details-format";

describe("store details format", () => {
  it("writes the till's payment methods as one sentence ending in a mix", () => {
    expect(paymentSentence(["cash", "card", "transfer", "credit", "mixed"])).toBe("Cash, card, transfer, credit, or a mix");
    expect(paymentSentence(["cash", "transfer"])).toBe("Cash or transfer");
    expect(paymentSentence(["card"])).toBe("Card");
  });

  it("falls back to the till's defaults for a missing, empty, double-encoded or malformed list", () => {
    const defaults = "Cash, card, transfer, credit, or a mix";
    expect(paymentSentence(null)).toBe(defaults);
    expect(paymentSentence([])).toBe(defaults);
    expect(paymentSentence({ cash: true })).toBe(defaults);
    expect(paymentSentence("not json")).toBe(defaults);
    expect(paymentSentence('["cash","card"]')).toBe("Cash or card");
  });

  it("names the money and the time zone the way the design does", () => {
    expect(currencyLabel("NGN")).toBe("Naira (₦)");
    expect(currencyLabel("XAF")).toBe("CFA franc (FCFA)");
    expect(timezoneLabel("Africa/Lagos", new Date("2026-12-24T12:00:00Z"))).toBe("Lagos (UTC+1)");
    expect(timezoneLabel("UTC")).toBe("UTC");
    expect(timezoneLabel("Not/AZone")).toBe("Not/AZone");
  });

  it("shows the PCN licence row only for a pharmacy, or when one is already recorded", () => {
    expect(showsPcnLicence({ store_type: "pharmacy", pcn_license: null })).toBe(true);
    expect(showsPcnLicence({ store_type: "hardware", pcn_license: null })).toBe(false);
    expect(showsPcnLicence({ store_type: "hardware", pcn_license: "PCN-1" })).toBe(true);
  });
});
