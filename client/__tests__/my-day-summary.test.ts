import { describe, it, expect } from "vitest";
import { buildMyDayMessage, myDayWhatsAppLink } from "@/lib/utils/my-day-summary";

const summary = {
  staffName: "Store1 Cashier1",
  storeName: "Pikalocal Store",
  day: "2026-12-15",
  sales: 3,
  total: 2400,
  byMethod: { cash: 1700, transfer: 300, card: 0, credit: 400, other: 0 },
  refunds: 0,
  paidOut: 100,
  cashFromSales: 1600,
};
const money = (n: number) => `₦${n.toLocaleString("en-NG")}`;

describe("buildMyDayMessage", () => {
  it("reads as a plain end-of-day note for the owner, skipping methods nobody used", () => {
    expect(buildMyDayMessage(summary, money)).toBe(
      [
        "Daily close · Tue 15/12/2026",
        "Store1 Cashier1 · Pikalocal Store",
        "3 sales · ₦2,400",
        "Cash ₦1,700 · Transfer ₦300 · On credit ₦400",
        "Refunds ₦0 · Paid out ₦100",
        "Cash from my sales to hand in: ₦1,600 (plus the opening float)",
      ].join("\n"),
    );
  });

  it("says there were no sales rather than listing zeros", () => {
    const message = buildMyDayMessage({ ...summary, sales: 0, total: 0, byMethod: { cash: 0, transfer: 0, card: 0, credit: 0, other: 0 } }, money);
    expect(message).toContain("No sales");
    expect(message).not.toContain("Cash ₦0");
  });
});

describe("myDayWhatsAppLink", () => {
  it("encodes the note into a WhatsApp share link", () => {
    expect(myDayWhatsAppLink("a b\nc&d")).toBe("https://wa.me/?text=a%20b%0Ac%26d");
  });
});
