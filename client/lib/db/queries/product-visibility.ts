import { query, transaction, update, getActiveStoreId } from "@/lib/db/local-database";
import type { BulkListingPreview, BulkListingResult } from "@/lib/utils/bulk-online-listing";

function storeScope(): { clause: string; params: string[] } {
  const storeId = getActiveStoreId();
  return storeId ? { clause: " AND (store_id = ? OR store_id IS NULL)", params: [storeId] } : { clause: "", params: [] };
}

// Bulk publish/unpublish for the online storefront, always across the whole active store.
// Rationale: docs/CLIENT_LIB_COMMENTS.md#db-queries-product-visibility-L3
export async function setProductsShowOnline(showOnline: boolean, maxToList?: number): Promise<BulkListingResult> {
  const scope = storeScope();
  const stateFilter = showOnline ? "COALESCE(show_online, 0) = 0" : "show_online = 1";
  const found = await query<{ id: string; is_controlled: number | null }>(
    `SELECT id, is_controlled FROM products WHERE _deleted = 0 AND ${stateFilter}${scope.clause} ORDER BY name, id`,
    scope.params,
  );

  const listable = showOnline ? found.filter((row) => !row.is_controlled) : found;
  const rows = showOnline && maxToList !== undefined ? listable.slice(0, Math.max(0, maxToList)) : listable;

  if (rows.length > 0) {
    await transaction(async () => {
      for (const row of rows) {
        await update("products", row.id, { show_online: showOnline ? 1 : 0 });
      }
    });
  }

  return {
    changed: rows.length,
    skippedCap: listable.length - rows.length,
    skippedControlled: found.length - listable.length,
  };
}

export async function previewBulkListing(): Promise<BulkListingPreview> {
  const scope = storeScope();
  const rows = await query<{ to_list: number | null; controlled: number | null; listed: number | null }>(
    `SELECT
       SUM(CASE WHEN COALESCE(show_online, 0) = 0 AND COALESCE(is_controlled, 0) = 0 THEN 1 ELSE 0 END) AS to_list,
       SUM(CASE WHEN COALESCE(show_online, 0) = 0 AND COALESCE(is_controlled, 0) != 0 THEN 1 ELSE 0 END) AS controlled,
       SUM(CASE WHEN show_online = 1 THEN 1 ELSE 0 END) AS listed
     FROM products WHERE _deleted = 0${scope.clause}`,
    scope.params,
  );
  return {
    toList: Number(rows[0]?.to_list ?? 0),
    controlled: Number(rows[0]?.controlled ?? 0),
    listed: Number(rows[0]?.listed ?? 0),
  };
}

export async function countListedProducts(): Promise<number> {
  const scope = storeScope();
  const rows = await query<{ listed: number }>(
    `SELECT COUNT(*) AS listed FROM products WHERE _deleted = 0 AND show_online = 1${scope.clause}`,
    scope.params,
  );
  return Number(rows[0]?.listed ?? 0);
}
