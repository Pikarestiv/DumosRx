import { query } from "@/lib/db/local-database";
import { getActiveStoreId } from "@/lib/db/core";
import type { AuditLogRow } from "@/lib/types/audit-log";
import { activityKindCondition, type ActivityKind } from "@/lib/activity-kinds";

export type ActivityLogSortKey = "created_at" | "action" | "user_name";

// Whitelisted, not interpolated from arbitrary caller input:
// Rationale: docs/CLIENT_LIB_COMMENTS.md#line-db-queries-activity-log-ts-L7
const SORT_COLUMNS: Record<ActivityLogSortKey, string> = {
  created_at: "al.created_at",
  action: "al.action",
  user_name: "user_name",
};

export interface ActivityLogFilters {
  from?: string;
  to?: string;
  action?: string;
  userId?: string;
  role?: string;
  tableName?: string;
  kind?: ActivityKind;
  page?: number;
  pageSize?: number;
  sortKey?: ActivityLogSortKey;
  sortDirection?: "asc" | "desc";
}

export interface ActivityLogResult {
  rows: AuditLogRow[];
  total: number;
}

// The general-purpose, paginated version of what getProductHistory() does for a single product:
// Rationale: docs/CLIENT_LIB_COMMENTS.md#db-queries-activity-log-ts-L35
export async function getActivityLog(
  filters: ActivityLogFilters = {},
): Promise<ActivityLogResult> {
  const { from, to, action, userId, role, tableName, kind, page = 1, pageSize = 50, sortKey = "created_at", sortDirection = "desc" } = filters;

  const conditions: string[] = ["(al._deleted = 0 OR al._deleted IS NULL)"];
  const params: (string | number)[] = [];

  const storeId = getActiveStoreId();
  if (storeId) {
    conditions.push("al.store_id = ?");
    params.push(storeId);
  }

  if (from) {
    conditions.push("al.created_at >= ?");
    params.push(from);
  }
  if (to) {
    conditions.push("al.created_at <= ?");
    params.push(to);
  }
  if (action) {
    conditions.push("al.action = ?");
    params.push(action);
  }
  if (userId) {
    conditions.push("al.user_id = ?");
    params.push(userId);
  }
  if (role) {
    conditions.push("u.role = ?");
    params.push(role);
  }
  if (tableName) {
    conditions.push("al.table_name = ?");
    params.push(tableName);
  }
  if (kind) {
    const condition = activityKindCondition(kind);
    conditions.push(`(${condition.sql})`);
    params.push(...condition.params);
  }

  const where = conditions.join(" AND ");

  const countResult = await query<{ count: number }>(
    `SELECT COUNT(*) as count
     FROM audit_logs al
     LEFT JOIN users u ON u.id = al.user_id
     WHERE ${where}`,
    params,
  );
  const total = countResult[0]?.count || 0;

  const offset = Math.max(0, (page - 1) * pageSize);
  const orderColumn = SORT_COLUMNS[sortKey] ?? SORT_COLUMNS.created_at;
  const orderDir = sortDirection === "asc" ? "ASC" : "DESC";
  const rows = await query<AuditLogRow>(
    `SELECT al.*, TRIM(u.first_name || ' ' || u.last_name) as user_name
     FROM audit_logs al
     LEFT JOIN users u ON u.id = al.user_id
     WHERE ${where}
     ORDER BY ${orderColumn} ${orderDir}
     LIMIT ? OFFSET ?`,
    [...params, pageSize, offset],
  );

  const enrichedRows = await enrichAuditRowsWithProductNames(rows || []);
  return { rows: enrichedRows, total };
}

function extractProductId(row: AuditLogRow): string | null {
  if (row.table_name === "products" && row.record_id) {
    return row.record_id;
  }
  if (!row.details) return null;
  try {
    const parsed = JSON.parse(row.details) as Record<string, unknown>;
    if (typeof parsed?.product_name === "string" && parsed.product_name) return null;
    if (typeof parsed?.product_id === "string" && parsed.product_id) {
      return parsed.product_id;
    }
  } catch {
    return null;
  }
  return null;
}

async function enrichAuditRowsWithProductNames(rows: AuditLogRow[]): Promise<AuditLogRow[]> {
  if (rows.length === 0) return rows;
  const rowProductIds = rows.map(extractProductId);
  const uniqueIds = Array.from(new Set(rowProductIds.filter((id): id is string => !!id)));
  if (uniqueIds.length === 0) return rows;

  const productNameById = new Map<string, string>();
  const CHUNK_SIZE = 400;
  for (let i = 0; i < uniqueIds.length; i += CHUNK_SIZE) {
    const chunk = uniqueIds.slice(i, i + CHUNK_SIZE);
    const placeholders = chunk.map(() => "?").join(", ");
    const products = await query<{ id: string; name: string }>(
      `SELECT id, name FROM products WHERE id IN (${placeholders})`,
      chunk,
    );
    for (const p of products) {
      if (p.name) productNameById.set(p.id, p.name);
    }
  }

  return rows.map((row, index) => {
    const pid = rowProductIds[index];
    if (!pid) return row;
    const productName = productNameById.get(pid);
    return productName ? { ...row, product_name: productName } : row;
  });
}

export async function getDistinctActivityActions(tableName?: string) {
  const storeId = getActiveStoreId();
  const conditions = ["(_deleted = 0 OR _deleted IS NULL)"];
  const params: string[] = [];
  if (storeId) {
    conditions.push("store_id = ?");
    params.push(storeId);
  }
  if (tableName) {
    conditions.push("table_name = ?");
    params.push(tableName);
  }
  const rows = await query<{ action: string }>(
    `SELECT DISTINCT action FROM audit_logs
     WHERE ${conditions.join(" AND ")}
     ORDER BY action ASC`,
    params,
  );
  return rows.map((r) => r.action);
}

export async function getDistinctActivityUsers(tableName?: string) {
  const storeId = getActiveStoreId();
  const conditions = ["(al._deleted = 0 OR al._deleted IS NULL)", "al.user_id IS NOT NULL"];
  const params: string[] = [];
  if (storeId) {
    conditions.push("al.store_id = ?");
    params.push(storeId);
  }
  if (tableName) {
    conditions.push("al.table_name = ?");
    params.push(tableName);
  }
  return query<{ user_id: string; user_name: string }>(
    `SELECT DISTINCT al.user_id, TRIM(u.first_name || ' ' || u.last_name) as user_name
     FROM audit_logs al
     LEFT JOIN users u ON u.id = al.user_id
     WHERE ${conditions.join(" AND ")}
     ORDER BY user_name ASC`,
    params,
  );
}
