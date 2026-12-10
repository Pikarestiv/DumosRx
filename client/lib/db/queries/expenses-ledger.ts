import { query } from "@/lib/db/local-database";
import { getActiveStoreId } from "@/lib/db/core";
import type { Expense } from "@/lib/db/queries/finance";

export interface ExpensesPage {
  rows: Expense[];
  /** Every row matching the scope, not just the ones in this page - so a caller
   * can tell whether there is anything older left to load. */
  total: number;
  /** Sum of `amount` over every row matching the scope. */
  amount: number;
}

export const EXPENSES_PAGE_SIZE = 50;

// One page of the expense ledger, newest first.
// Rationale: docs/CLIENT_LIB_COMMENTS.md#db-queries-finance-ts-L272
export async function getExpensesPage({
  viewerId,
  search,
  category,
  from,
  to,
  limit = EXPENSES_PAGE_SIZE,
  offset = 0,
}: {
  viewerId?: string;
  // Matched against the description, the same field the Expenses page's search box has always filtered on - in SQL rather than client-side, so s…
  // Rationale: docs/CLIENT_LIB_COMMENTS.md#db-queries-finance-ts-L289
  search?: string;
  /** Omitted or "All" means every category. */
  category?: string;
  /** Inclusive "YYYY-MM-DD" calendar dates; either may be omitted. */
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
} = {}): Promise<ExpensesPage> {
  const storeId = getActiveStoreId();
  const trimmedSearch = search?.trim();
  const categoryFilter = category && category !== "All" ? category : undefined;

  const scopeParams: (string | number)[] = [
    ...(viewerId ? [viewerId] : []),
    ...(storeId ? [storeId] : []),
    ...(trimmedSearch ? [`%${trimmedSearch}%`] : []),
    ...(categoryFilter ? [categoryFilter] : []),
    ...(from ? [from] : []),
    ...(to ? [to] : []),
  ];
  const scopeClause =
    `${viewerId ? " AND e.user_id = ?" : ""}` +
    `${storeId ? " AND e.store_id = ?" : ""}` +
    // LIKE is case-insensitive for ASCII in SQLite by default, matching the
    // toLowerCase()-based comparison this replaces.
    `${trimmedSearch ? " AND e.description LIKE ?" : ""}` +
    `${categoryFilter ? " AND e.category = ?" : ""}` +
    `${from ? " AND date(e.date) >= date(?)" : ""}` +
    `${to ? " AND date(e.date) <= date(?)" : ""}`;

  const [rows, countRows] = await Promise.all([
    query<Expense>(
      `SELECT e.*, TRIM(u.first_name || ' ' || u.last_name) as recorded_by_name
       FROM expenses e
       LEFT JOIN users u ON u.id = e.user_id
       WHERE e._deleted = 0${scopeClause}
       ORDER BY e.date DESC
       LIMIT ? OFFSET ?`,
      [...scopeParams, limit, offset],
    ),
    query<{ total: number; amount: number | null }>(
      `SELECT COUNT(*) as total, SUM(e.amount) as amount FROM expenses e WHERE e._deleted = 0${scopeClause}`,
      scopeParams,
    ),
  ]);

  return { rows, total: countRows[0]?.total || 0, amount: countRows[0]?.amount || 0 };
}

export async function getExpensesLifetimeTotal(
  viewerId?: string,
): Promise<number> {
  const storeId = getActiveStoreId();
  const params = [...(viewerId ? [viewerId] : []), ...(storeId ? [storeId] : [])];
  const rows = await query<{ total: number | null }>(
    `SELECT SUM(amount) as total FROM expenses
     WHERE _deleted = 0${viewerId ? " AND user_id = ?" : ""}${storeId ? " AND store_id = ?" : ""}`,
    params,
  );
  return rows[0]?.total || 0;
}
