import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import React from "react";
import { render, renderHook, screen, waitFor, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Database } from "sql.js";
import type { SaleItemDetail, SaleWithDetails } from "@/lib/types/sale";
import { createFinanceReportsDb } from "./helpers/finance-reports-db";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));

vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({ storeProfile: { currency: "NGN" }, storeType: "restaurant" }),
}));

const MIXED_DAY = "2026-11-10";
const UNTRACKED_ONLY_DAY = "2026-09-10";
const at = (day: string) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d, 12).toISOString();
};
const monthBounds = (day: string) => {
  const [y, m] = day.split("-").map(Number);
  return { from: new Date(y, m - 1, 1).toISOString(), to: new Date(y, m, 1).toISOString() };
};

function insertSale(db: Database, id: string, day: string, lines: [string, number, number | null][]) {
  const total = lines.reduce((sum, [, price]) => sum + price, 0);
  db.run(
    `INSERT INTO sales (id, transaction_number, subtotal, total_amount, tax_amount, payment_method, transaction_date, created_at, _deleted)
     VALUES (?, ?, ?, ?, 0, 'cash', ?, ?, 0)`,
    [id, `TXN-${id}`, total, total, at(day), at(day)],
  );
  lines.forEach(([productId, price, cost], index) =>
    db.run(
      `INSERT INTO sale_items (id, sale_id, product_id, quantity, unit_price, cost_price, total_price, _deleted)
       VALUES (?, ?, ?, 1, ?, ?, ?, 0)`,
      [`${id}-${index}`, id, productId, price, cost, price],
    ),
  );
}

const TRACKED: [string, number, number | null] = ["tracked", 6000, 4000];
const UNTRACKED: [string, number, number | null] = ["pizza", 4000, null];
const PHARMACY_SPOT: [string, number, number | null] = ["spot", 1000, 0];

function wrapper({ children }: { children: React.ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return React.createElement(QueryClientProvider, { client }, children);
}

describe("profit on sale lines without a cost", () => {
  let db: Database;

  beforeAll(async () => {
    db = await createFinanceReportsDb();
  });

  beforeEach(async () => {
    const core = await import("@/lib/db/core");
    core.setActiveStoreId(null);
    db.run(
      `DELETE FROM sales; DELETE FROM sale_items; DELETE FROM expenses; DELETE FROM returns; DELETE FROM return_items;
       DELETE FROM products;
       INSERT INTO products (id, name) VALUES ('tracked', 'burger'), ('pizza', 'chicken pizza'), ('spot', 'paracetamol');`,
    );
  });

  const seedMixed = (withUntracked = true) =>
    insertSale(db, "mixed", MIXED_DAY, withUntracked ? [TRACKED, UNTRACKED, PHARMACY_SPOT] : [TRACKED, PHARMACY_SPOT]);
  const seedUntrackedOnly = () => insertSale(db, "only", UNTRACKED_ONLY_DAY, [UNTRACKED]);

  describe("profit and loss report", () => {
    it("excludes uncosted revenue from gross profit and margin and reports it separately", async () => {
      seedMixed();
      const { fetchProfitLossReportData } = await import("@/lib/db/queries/reports");

      const [row] = await fetchProfitLossReportData(monthBounds(MIXED_DAY).from, monthBounds(MIXED_DAY).to);
      expect(row).toMatchObject({
        Revenue: "11000.00",
        COGS: "4000.00",
        "Revenue Without Cost": "4000.00",
        "Gross Profit": "3000.00",
        "Net Profit": "3000.00",
        "Margin %": "42.9%",
      });
    });

    it("shows Unknown, never 100%, for a month whose revenue is all uncosted", async () => {
      seedUntrackedOnly();
      const { fetchProfitLossReportData } = await import("@/lib/db/queries/reports");

      const [row] = await fetchProfitLossReportData(monthBounds(UNTRACKED_ONLY_DAY).from, monthBounds(UNTRACKED_ONLY_DAY).to);
      expect(row).toMatchObject({ "Gross Profit": "Unknown", "Net Profit": "Unknown", "Margin %": "Unknown" });
    });

    it("keeps a pharmacy cost-0 line as full profit when nothing is uncosted", async () => {
      seedMixed(false);
      const { fetchProfitLossReportData } = await import("@/lib/db/queries/reports");

      const [row] = await fetchProfitLossReportData(monthBounds(MIXED_DAY).from, monthBounds(MIXED_DAY).to);
      expect(row).toMatchObject({ "Gross Profit": "3000.00", "Revenue Without Cost": "0.00", "Margin %": "42.9%" });
    });
  });

  describe("business intelligence dashboard and monthly trend", () => {
    const renderBI = async (day: string) => {
      const { useBIData } = await import("@/lib/hooks/use-bi-data");
      return renderHook(() => useBIData({ from: day, to: day }, undefined, "overview"), { wrapper });
    };

    it("subtracts uncosted revenue before cost and reports it", async () => {
      seedMixed();
      const { result } = await renderBI(MIXED_DAY);

      await waitFor(() => expect(result.current.netSales).toBe(11000));
      expect(result.current.grossProfit).toBe(3000);
      expect(result.current.uncostedRevenue).toBe(4000);
      expect(result.current.grossMarginKnown).toBe(true);
      await waitFor(() => expect(result.current.monthlySalesData.at(-1)?.grossProfit).toBe(3000));
      expect(result.current.monthlySalesData.at(-1)?.uncostedRevenue).toBe(4000);
    });

    it("marks the margin unknown when every sale in the window is uncosted", async () => {
      seedUntrackedOnly();
      const { result } = await renderBI(UNTRACKED_ONLY_DAY);

      await waitFor(() => expect(result.current.netSales).toBe(4000));
      expect(result.current.grossMarginKnown).toBe(false);
      await waitFor(() => expect(result.current.monthlySalesData.at(-1)?.uncostedRevenue).toBe(4000));
      expect(result.current.monthlySalesData.at(-1)?.profit).toBeNull();
    });

    it("leaves a product with only uncosted sales without a margin", async () => {
      seedMixed();
      const { result } = await renderBI(MIXED_DAY);

      await waitFor(() => expect(result.current.productPerformance).toHaveLength(3));
      const margins = new Map(result.current.productPerformance.map((p) => [p.id, p.margin]));
      expect(margins.get("pizza")).toBeNull();
      expect(margins.get("spot")).toBe(100);
    });

    it("keeps today's figures with no uncosted line", async () => {
      seedMixed(false);
      const { result } = await renderBI(MIXED_DAY);

      await waitFor(() => expect(result.current.netSales).toBe(7000));
      expect(result.current.grossProfit).toBe(3000);
      expect(result.current.uncostedRevenue).toBe(0);
      await waitFor(() => expect(result.current.monthlySalesData.at(-1)?.grossProfit).toBe(3000));
    });
  });

  describe("finance month figures", () => {
    it("pairs the month's cost with its uncosted revenue", async () => {
      seedMixed();
      const { getCurrentMonthCOGS } = await import("@/lib/db/queries/finance");

      expect(await getCurrentMonthCOGS(monthBounds(MIXED_DAY))).toEqual({ cogs: 4000, uncostedRevenue: 4000 });
    });
  });

  describe("daily close", () => {
    const renderClose = async (day: string) => {
      const { useDailyCloseData } = await import("@/lib/hooks/use-daily-close-data");
      return renderHook(() => useDailyCloseData(day, true), { wrapper });
    };

    it("counts the costed lines' profit and names the uncosted sales", async () => {
      seedMixed();
      const { result } = await renderClose(MIXED_DAY);

      await waitFor(() => expect(result.current.totalProfit).toBe(3000));
      expect(result.current.uncostedRevenue).toBe(4000);
      expect(result.current.profitKnown).toBe(true);
    });

    it("marks the day's profit unknown when every sale is uncosted", async () => {
      seedUntrackedOnly();
      const { result } = await renderClose(UNTRACKED_ONLY_DAY);

      await waitFor(() => expect(result.current.uncostedRevenue).toBe(4000));
      expect(result.current.profitKnown).toBe(false);
    });

    it("keeps today's figure with no uncosted line", async () => {
      seedMixed(false);
      const { result } = await renderClose(MIXED_DAY);

      await waitFor(() => expect(result.current.totalProfit).toBe(3000));
      expect(result.current.profitKnown).toBe(true);
    });
  });

  describe("transaction summary", () => {
    const line = (product_id: string, total_price: number, cost_price: number | null) =>
      ({ id: product_id, sale_id: "s", product_id, quantity: 1, unit_price: total_price, total_price, cost_price, med_cost_price: cost_price }) as unknown as SaleItemDetail;
    const sale = (total: number) => ({ id: "s", total_amount: total }) as SaleWithDetails;

    it("counts only costed lines and the pharmacy cost-0 line as profit", async () => {
      const { computeSaleProfit } = await import("@/components/pos/transaction-summary-grid");

      expect(computeSaleProfit(sale(11000), [line("t", 6000, 4000), line("p", 4000, null), line("s", 1000, 0)], 0)).toBe(3000);
      expect(computeSaleProfit(sale(1000), [line("s", 1000, 0)], 0)).toBe(1000);
      expect(computeSaleProfit(sale(4000), [line("p", 4000, null)], 0)).toBeNull();
    });

    it("shows Unknown for a sale whose lines have no cost", async () => {
      const { TransactionSummaryGrid } = await import("@/components/pos/transaction-summary-grid");
      act(() => {
        render(<TransactionSummaryGrid sale={sale(4000)} totalRefunded={0} profit={null} showProfit currencyCode="NGN" />);
      });

      expect(screen.getByText("Unknown").textContent).toBe("Unknown");
      expect(screen.queryByText("Some items have no cost price")).not.toBeNull();
    });
  });

  describe("line helpers", () => {
    it("gives no line profit without a cost and formats it as Unknown", async () => {
      const { lineGrossProfit, formatKnownMoney } = await import("@/lib/utils/sale-line-profit");

      expect(lineGrossProfit({ cost_price: null, total_price: 4000, quantity: 1 })).toBeNull();
      expect(lineGrossProfit({ cost_price: 0, total_price: 1000, quantity: 1 })).toBe(1000);
      expect(lineGrossProfit({ cost_price: 4000, total_price: 6000, quantity: 1 })).toBe(2000);
      expect(formatKnownMoney(null, (n) => `N${n}`)).toBe("Unknown");
      expect(formatKnownMoney(0, (n) => `N${n}`)).toBe("N0");
    });
  });

  describe("returns of uncosted lines and exact sale_item cost", () => {
    it("nets returned uncosted lines across BI, P&L export, Finance, and Daily Close, and uses exact sale_item_id cost", async () => {
      insertSale(db, "mixed-ret", MIXED_DAY, [
        ["tracked", 6000, 4000],
        ["tracked", 6000, 2500],
        ["pizza", 4000, null],
      ]);
      const retTime = `${MIXED_DAY} 12:00:00`;
      db.run(
        `INSERT INTO returns (id, sale_id, user_id, total_refunded, created_at, _deleted) VALUES ('ret-1', 'mixed-ret', 'u1', 10000, '${retTime}', 0)`,
      );
      db.run(
        `INSERT INTO return_items (id, return_id, sale_item_id, product_id, quantity, unit_price, subtotal, _deleted)
         VALUES
           ('ri-u', 'ret-1', 'mixed-ret-2', 'pizza', 1, 4000, 4000, 0),
           ('ri-c', 'ret-1', 'mixed-ret-1', 'tracked', 1, 6000, 6000, 0)`,
      );

      const { fetchProfitLossReportData } = await import("@/lib/db/queries/reports");
      const [plRow] = await fetchProfitLossReportData(monthBounds(MIXED_DAY).from, monthBounds(MIXED_DAY).to);
      expect(plRow).toMatchObject({
        Revenue: "6000.00",
        COGS: "4000.00",
        "Revenue Without Cost": "0.00",
        "Gross Profit": "2000.00",
      });

      const { getCurrentMonthCOGS } = await import("@/lib/db/queries/finance");
      expect(await getCurrentMonthCOGS(monthBounds(MIXED_DAY))).toEqual({ cogs: 4000, uncostedRevenue: 0 });

      const { useBIData } = await import("@/lib/hooks/use-bi-data");
      const bi = renderHook(() => useBIData({ from: MIXED_DAY, to: MIXED_DAY }, undefined, "overview"), { wrapper });
      await waitFor(() => expect(bi.result.current.netSales).toBe(6000));
      expect(bi.result.current.grossProfit).toBe(2000);
      expect(bi.result.current.uncostedRevenue).toBe(0);

      const { useDailyCloseData } = await import("@/lib/hooks/use-daily-close-data");
      const close = renderHook(() => useDailyCloseData(MIXED_DAY, true), { wrapper });
      await waitFor(() => expect(close.result.current.totalProfit).toBe(2000));
      expect(close.result.current.uncostedRevenue).toBe(0);

      const { getDailyCloseData } = await import("@/lib/db/queries/sales");
      const dailyClose = await getDailyCloseData(MIXED_DAY, "restaurant");
      const trackedReturn = dailyClose.returnItemsToday.find((ri) => ri.id === "ri-c");
      expect(trackedReturn?.med_cost_price).toBe(2500);
    });
  });
});
