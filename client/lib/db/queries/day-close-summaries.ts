import { query } from "@/lib/db";
import { getActiveStoreId } from "@/lib/db/core";
import { buildDailySeries } from "@/lib/utils/daily-sales-series";
import { paymentMethodShareSql } from "./payment-method-share-sql";

export interface DayCloseSummary {
  day: string;
  transactions: number;
  totalSales: number;
  cash: number;
  transfer: number;
  card: number;
  credit: number;
  refunds: number;
  paidOut: number;
}

const share = (method: "cash" | "transfer" | "card" | "credit") =>
  `SUM(s.total_amount * ${paymentMethodShareSql("s.", method)})`;

export async function getDayCloseSummaries(from: string, to: string): Promise<DayCloseSummary[]> {
  const storeId = getActiveStoreId();
  const store = (column: string) => (storeId ? ` AND ${column} = ?` : "");
  const params = storeId ? [from, to, storeId] : [from, to];
  const [salesRows, refundRows, expenseRows] = await Promise.all([
    query<{ day: string; transactions: number; total: number; cash: number; transfer: number; card: number; credit: number }>(
      `SELECT date(s.transaction_date, 'localtime') as day, COUNT(*) as transactions, SUM(s.total_amount) as total,
         ${share("cash")} as cash, ${share("transfer")} as transfer, ${share("card")} as card, ${share("credit")} as credit
       FROM sales s
       WHERE s.transaction_date >= ? AND s.transaction_date <= ? AND (s._deleted = 0 OR s._deleted IS NULL)${store("s.store_id")}
       GROUP BY day`,
      params,
    ),
    query<{ day: string; refunds: number }>(
      `SELECT date(created_at, 'localtime') as day, SUM(total_refunded) as refunds FROM returns
       WHERE created_at >= ? AND created_at <= ? AND (_deleted = 0 OR _deleted IS NULL)${store("store_id")}
       GROUP BY day`,
      params,
    ),
    query<{ day: string; paid: number }>(
      `SELECT date(date) as day, SUM(amount) as paid FROM expenses
       WHERE _deleted = 0 AND date(date) >= date(?, 'localtime') AND date(date) <= date(?, 'localtime')
         AND (lower(payment_method) = 'cash' OR payment_method IS NULL OR payment_method = '')${store("store_id")}
       GROUP BY day`,
      params,
    ),
  ]);

  const series = buildDailySeries(from, to, []);
  const active = new Set([...salesRows.map((r) => r.day), ...refundRows.map((r) => r.day), ...expenseRows.map((r) => r.day)]);
  const days = series ? series.map((point) => point.day) : Array.from(active);
  return days
    .sort((a, b) => b.localeCompare(a))
    .map((day) => {
      const sales = salesRows.find((r) => r.day === day);
      return {
        day,
        transactions: sales?.transactions ?? 0,
        totalSales: sales?.total ?? 0,
        cash: sales?.cash ?? 0,
        transfer: sales?.transfer ?? 0,
        card: sales?.card ?? 0,
        credit: sales?.credit ?? 0,
        refunds: refundRows.find((r) => r.day === day)?.refunds ?? 0,
        paidOut: expenseRows.find((r) => r.day === day)?.paid ?? 0,
      };
    });
}
