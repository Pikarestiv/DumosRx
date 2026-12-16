import { describe, it, expect } from "vitest";
import { formatReportCell, reportTotals, shortReceiptNumber } from "@/lib/utils/report-cell-format";

const layout = { moneyColumns: ["Total", "Net Profit"], totalColumns: ["Total", "Qty", "Net Profit"], receiptColumn: "Transaction #" };

describe("formatReportCell", () => {
  it("shows money with the currency sign, thousands separators and whole naira", () => {
    expect(formatReportCell("Total", 18000, layout, "NGN")).toBe("₦18,000");
    expect(formatReportCell("Total", "1500.40", layout, "NGN")).toBe("₦1,500");
    expect(formatReportCell("Total", -250, layout, "NGN")).toBe("-₦250");
  });

  it("leaves words like Unknown and empty cells alone", () => {
    expect(formatReportCell("Net Profit", "Unknown", layout, "NGN")).toBe("Unknown");
    expect(formatReportCell("Total", null, layout, "NGN")).toBe("");
  });

  it("shortens a receipt number to what people read off a receipt", () => {
    expect(formatReportCell("Transaction #", "TXN-0EE664AB12CD", layout, "NGN")).toBe("…64AB12CD");
    expect(shortReceiptNumber("R-0101")).toBe("R-0101");
    expect(shortReceiptNumber("TXN-1734274567890")).toBe("…74567890");
    expect(shortReceiptNumber("TXN-AB12")).toBe("…AB12");
  });

  it("keeps the end of a long receipt number so receipts sharing a prefix stay distinct", () => {
    expect(shortReceiptNumber("TXN-ABCD1234-0001")).not.toBe(shortReceiptNumber("TXN-ABCD1234-0002"));
    expect(shortReceiptNumber("TXN-ABCD1234-0002")).toBe("…234-0002");
  });

  it("passes other columns through as text", () => {
    expect(formatReportCell("Cashier", "Ada Obi", layout, "NGN")).toBe("Ada Obi");
    expect(formatReportCell("Qty", 3, layout, "NGN")).toBe("3");
  });
});

describe("reportTotals", () => {
  it("sums the total columns and formats money ones", () => {
    const totals = reportTotals(
      [{ Total: 1000, Qty: 2, "Net Profit": "300.00" }, { Total: "500.50", Qty: 1, "Net Profit": "100.00" }],
      layout,
      "NGN",
    );
    expect(totals).toEqual({ Total: "₦1,501", Qty: "3", "Net Profit": "₦400" });
  });

  it("says Unknown rather than a partial sum when a value is unknown", () => {
    expect(reportTotals([{ "Net Profit": "Unknown" }, { "Net Profit": "5.00" }], layout, "NGN")["Net Profit"]).toBe("Unknown");
  });

  it("returns nothing for a report without total columns or rows", () => {
    expect(reportTotals([], layout, "NGN")).toEqual({});
    expect(reportTotals([{ Total: 1 }], { moneyColumns: [], totalColumns: [] }, "NGN")).toEqual({});
  });
});
