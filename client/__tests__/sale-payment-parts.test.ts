import { describe, it, expect } from "vitest";
import { daySalesTotals, salePaymentParts, saleUsesMethod } from "@/lib/utils/sale-payment-parts";

const sale = (method: string, total: number, details: unknown = null, change = 0) => ({
  payment_method: method,
  total_amount: total,
  change_given: change,
  payment_details: details == null ? null : typeof details === "string" ? details : JSON.stringify(details),
});

describe("salePaymentParts", () => {
  it("puts a single-method sale wholly under that method, folding mobile into transfer", () => {
    expect(salePaymentParts(sale("cash", 1000))).toEqual({ cash: 1000, card: 0, transfer: 0, credit: 0, other: 0 });
    expect(salePaymentParts(sale("mobile", 500)).transfer).toBe(500);
    expect(salePaymentParts(sale("CARD", 200)).card).toBe(200);
  });

  it("splits a mixed sale by what each method paid, net of the change handed back in cash", () => {
    const parts = salePaymentParts(sale("mixed", 1000, { splits: [{ method: "cash", amount: 800 }, { method: "transfer", amount: 300 }] }, 100));
    expect(parts).toEqual({ cash: 700, card: 0, transfer: 300, credit: 0, other: 0 });
  });

  it("puts unknown, blank or unreadable payments under other so the parts still add up", () => {
    expect(salePaymentParts(sale("", 300)).other).toBe(300);
    expect(salePaymentParts(sale("mixed", 400, "not json")).other).toBe(400);
    expect(salePaymentParts(sale("mixed", 400, { splits: [{ method: "voucher", amount: 400 }] })).other).toBe(400);
  });

  it("scales splits that don't add up to the sale so the parts always total the sale", () => {
    const parts = salePaymentParts(sale("mixed", 1000, { splits: [{ method: "cash", amount: 300 }, { method: "card", amount: 300 }] }));
    expect(parts.cash + parts.card).toBeCloseTo(1000);
    expect(parts.cash).toBeCloseTo(500);
  });
});

describe("saleUsesMethod", () => {
  it("counts a split sale under each method it used", () => {
    const split = sale("mixed", 1000, { splits: [{ method: "cash", amount: 700 }, { method: "mobile", amount: 300 }] });
    expect(saleUsesMethod(split, "cash")).toBe(true);
    expect(saleUsesMethod(split, "transfer")).toBe(true);
    expect(saleUsesMethod(split, "card")).toBe(false);
    expect(saleUsesMethod(split, "all")).toBe(true);
  });
});

describe("daySalesTotals", () => {
  it("gives each method whole kobo that add up exactly to the day's sales, putting the leftover kobo on the largest", () => {
    const thirds = sale("mixed", 100, { splits: [{ method: "cash", amount: 1 }, { method: "transfer", amount: 1 }, { method: "card", amount: 1 }] });
    expect(daySalesTotals([thirds]).byMethod).toEqual({ cash: 33.34, card: 33.33, transfer: 33.33, credit: 0, other: 0 });
    const totals = daySalesTotals([thirds, thirds, thirds, sale("cash", 0.1), sale("card", 0.2)]);
    expect(totals.total).toBe(300.3);
    expect(totals.byMethod).toEqual({ cash: 100.1, card: 100.2, transfer: 100, credit: 0, other: 0 });
  });

  it("keeps a day with no sales at zero", () => {
    expect(daySalesTotals([])).toEqual({ total: 0, count: 0, byMethod: { cash: 0, card: 0, transfer: 0, credit: 0, other: 0 }, methodCounts: { cash: 0, card: 0, transfer: 0, credit: 0, other: 0 } });
  });
});
