import { query } from "@/lib/db";
import { getActiveStoreId } from "@/lib/db/core";
import type { HourCount } from "@/lib/utils/analytics-insights";

const NAME_SQL = (alias: string) => `TRIM(COALESCE(${alias}.first_name, '') || ' ' || COALESCE(${alias}.last_name, ''))`;

function scope(column: string) {
  const storeId = getActiveStoreId();
  return { sql: storeId ? ` AND ${column} = ?` : "", params: storeId ? [storeId] : [] };
}

export async function getSalesByHour(from: string, to: string): Promise<HourCount[]> {
  const store = scope("store_id");
  return query<HourCount>(
    `SELECT CAST(strftime('%H', transaction_date, 'localtime') AS INTEGER) as hour, COUNT(*) as sales, SUM(total_amount) as total
     FROM sales WHERE transaction_date >= ? AND transaction_date <= ? AND (_deleted = 0 OR _deleted IS NULL)${store.sql}
     GROUP BY hour ORDER BY hour`,
    [from, to, ...store.params],
  );
}

export interface CustomerSalesSummary {
  transactions: number;
  namedTransactions: number;
  walkInTotal: number;
  customersWhoBought: number;
  topCustomers: { name: string; sales: number; spent: number; owes: number }[];
}

export async function getCustomerSalesSummary(from: string, to: string): Promise<CustomerSalesSummary> {
  const store = scope("s.store_id");
  const params = [from, to, ...store.params];
  const where = `s.transaction_date >= ? AND s.transaction_date <= ? AND (s._deleted = 0 OR s._deleted IS NULL)${store.sql}`;
  const [[totals], topCustomers] = await Promise.all([
    query<{ transactions: number; named: number; walkIn: number | null; customers: number }>(
      `SELECT COUNT(*) as transactions, COUNT(s.customer_id) as named,
         SUM(CASE WHEN s.customer_id IS NULL THEN s.total_amount ELSE 0 END) as walkIn,
         COUNT(DISTINCT s.customer_id) as customers
       FROM sales s WHERE ${where}`,
      params,
    ),
    query<{ name: string; sales: number; spent: number; owes: number }>(
      `SELECT ${NAME_SQL("c")} as name, COUNT(*) as sales, SUM(s.total_amount) as spent, COALESCE(c.outstanding_balance, 0) as owes
       FROM sales s JOIN customers c ON c.id = s.customer_id
       WHERE ${where} GROUP BY c.id ORDER BY spent DESC LIMIT 10`,
      params,
    ),
  ]);
  return {
    transactions: totals?.transactions ?? 0,
    namedTransactions: totals?.named ?? 0,
    walkInTotal: totals?.walkIn ?? 0,
    customersWhoBought: totals?.customers ?? 0,
    topCustomers,
  };
}

export interface StaffSummary {
  id: string;
  name: string;
  sales: number;
  total: number;
  refunds: number;
  discounts: number;
  paidOut: number;
}

export async function getStaffSummary(from: string, to: string): Promise<StaffSummary[]> {
  const sales = scope("s.store_id");
  const returns = scope("r.store_id");
  const expenses = scope("e.store_id");
  return query<StaffSummary>(
    `SELECT u.id, ${NAME_SQL("u")} as name,
       COALESCE(sv.sales, 0) as sales, COALESCE(sv.total, 0) as total,
       COALESCE(rv.refunds, 0) as refunds, COALESCE(sv.discounts, 0) as discounts, COALESCE(ev.paid, 0) as paidOut
     FROM users u
     LEFT JOIN (SELECT s.user_id, COUNT(*) as sales, SUM(s.total_amount) as total, SUM(IFNULL(s.discount_total, 0)) as discounts
       FROM sales s WHERE s.transaction_date >= ? AND s.transaction_date <= ? AND (s._deleted = 0 OR s._deleted IS NULL)${sales.sql} GROUP BY s.user_id) sv ON sv.user_id = u.id
     LEFT JOIN (SELECT r.user_id, SUM(r.total_refunded) as refunds
       FROM returns r WHERE r.created_at >= ? AND r.created_at <= ? AND (r._deleted = 0 OR r._deleted IS NULL)${returns.sql} GROUP BY r.user_id) rv ON rv.user_id = u.id
     LEFT JOIN (SELECT e.user_id, SUM(e.amount) as paid
       FROM expenses e WHERE e._deleted = 0 AND date(e.date) >= date(?, 'localtime') AND date(e.date) <= date(?, 'localtime')
         AND (lower(e.payment_method) = 'cash' OR e.payment_method IS NULL OR e.payment_method = '')${expenses.sql} GROUP BY e.user_id) ev ON ev.user_id = u.id
     WHERE (u._deleted = 0 OR u._deleted IS NULL)
       AND (sv.sales IS NOT NULL OR rv.refunds IS NOT NULL OR ev.paid IS NOT NULL)
     ORDER BY total DESC, name ASC`,
    [from, to, ...sales.params, from, to, ...returns.params, from, to, ...expenses.params],
  );
}

export async function getStockValueAtSellingPrice(): Promise<number> {
  const store = scope("sb.store_id");
  const [row] = await query<{ value: number | null }>(
    `SELECT SUM(sb.quantity * p.selling_price) as value FROM stock_batches sb JOIN products p ON p.id = sb.product_id
     WHERE (sb._deleted = 0 OR sb._deleted IS NULL) AND (p._deleted = 0 OR p._deleted IS NULL) AND sb.quantity > 0${store.sql}`,
    store.params,
  );
  return row?.value ?? 0;
}
