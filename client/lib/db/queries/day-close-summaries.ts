import { query } from "@/lib/db";
import { getActiveStoreId } from "@/lib/db/core";
import { paymentMethodShareSql } from "./payment-method-share-sql";

export interface DayCloseSummary {
  day: string;
  transactions: number;
  totalSales: number;
  cashTaken: number;
  refunds: number;
  staff: string[];
}

export async function getDayCloseSummaries(from: string, to: string): Promise<DayCloseSummary[]> {
  const storeId = getActiveStoreId();
  const [salesRows, refundRows] = await Promise.all([
    query<{ day: string; transactions: number; total: number; cash: number; staff: string | null }>(
      `SELECT date(s.transaction_date, 'localtime') as day, COUNT(*) as transactions, SUM(s.total_amount) as total,
         SUM(s.total_amount * ${paymentMethodShareSql("s.", "cash")}) as cash,
         GROUP_CONCAT(DISTINCT NULLIF(TRIM(COALESCE(u.first_name, '') || ' ' || COALESCE(u.last_name, '')), '')) as staff
       FROM sales s LEFT JOIN users u ON u.id = s.user_id
       WHERE s.transaction_date >= ? AND s.transaction_date <= ? AND (s._deleted = 0 OR s._deleted IS NULL)${storeId ? " AND s.store_id = ?" : ""}
       GROUP BY day`,
      storeId ? [from, to, storeId] : [from, to],
    ),
    query<{ day: string; refunds: number }>(
      `SELECT date(created_at, 'localtime') as day, SUM(total_refunded) as refunds FROM returns
       WHERE created_at >= ? AND created_at <= ? AND (_deleted = 0 OR _deleted IS NULL)${storeId ? " AND store_id = ?" : ""}
       GROUP BY day`,
      storeId ? [from, to, storeId] : [from, to],
    ),
  ]);
  const days = Array.from(new Set([...salesRows.map((r) => r.day), ...refundRows.map((r) => r.day)]));
  return days
    .sort((a, b) => b.localeCompare(a))
    .map((day) => {
      const sales = salesRows.find((r) => r.day === day);
      return {
        day,
        transactions: sales?.transactions ?? 0,
        totalSales: sales?.total ?? 0,
        cashTaken: sales?.cash ?? 0,
        refunds: refundRows.find((r) => r.day === day)?.refunds ?? 0,
        staff: sales?.staff ? sales.staff.split(",").sort() : [],
      };
    });
}
