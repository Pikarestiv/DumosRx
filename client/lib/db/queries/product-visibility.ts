import { query, transaction, update, getActiveStoreId } from "@/lib/db/local-database";
import type { BulkListingPreview, BulkListingResult } from "@/lib/utils/bulk-online-listing";

function storeScope(): { clause: string; params: string[] } {
  const storeId = getActiveStoreId();
  return storeId ? { clause: " AND (store_id = ? OR store_id IS NULL)", params: [storeId] } : { clause: "", params: [] };
}

const SELLABLE_SQL = "COALESCE(is_controlled, 0) = 0 AND COALESCE(is_addon, 0) = 0";
const CONTROLLED_SQL = "COALESCE(is_controlled, 0) = 1";
const LISTING_SLOTS_SQL = "COUNT(DISTINCT CASE WHEN variant_group IS NULL THEN id END) + COUNT(DISTINCT variant_group)";

type ListableRow = { id: string; is_controlled: number | null; is_addon: number | null; variant_group: string | null };

async function listedGroups(scope: { clause: string; params: string[] }): Promise<Set<string>> {
  const rows = await query<{ variant_group: string }>(
    `SELECT DISTINCT variant_group FROM products
     WHERE _deleted = 0 AND show_online = 1 AND ${SELLABLE_SQL} AND variant_group IS NOT NULL${scope.clause}`,
    scope.params,
  );
  return new Set(rows.map((row) => row.variant_group));
}

function takeWholeGroups(rows: ListableRow[], slots: number, alreadyListed: Set<string>): ListableRow[] {
  const groups = new Map<string, ListableRow[]>();
  for (const row of rows) {
    const key = row.variant_group === null ? `p:${row.id}` : `g:${row.variant_group}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  const taken: ListableRow[] = [];
  let free = Math.max(0, slots);
  for (const members of groups.values()) {
    const group = members[0].variant_group;
    if (group === null || !alreadyListed.has(group)) {
      if (free === 0) continue;
      free -= 1;
    }
    taken.push(...members);
  }
  return taken;
}

// Bulk publish/unpublish for the online storefront, always across the whole active store.
// Rationale: docs/CLIENT_LIB_COMMENTS.md#db-queries-product-visibility-L3
export async function setProductsShowOnline(showOnline: boolean, maxToList?: number): Promise<BulkListingResult> {
  const scope = storeScope();
  const stateFilter = showOnline ? "COALESCE(show_online, 0) = 0" : "show_online = 1";
  const found = await query<ListableRow>(
    `SELECT id, is_controlled, is_addon, variant_group FROM products WHERE _deleted = 0 AND COALESCE(is_addon, 0) = 0 AND ${stateFilter}${scope.clause} ORDER BY name, id`,
    scope.params,
  );

  const listable = showOnline ? found.filter((row) => !row.is_controlled && !row.is_addon) : found;
  const rows =
    showOnline && maxToList !== undefined ? takeWholeGroups(listable, maxToList, await listedGroups(scope)) : listable;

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
       (SELECT ${LISTING_SLOTS_SQL} FROM products
        WHERE _deleted = 0 AND COALESCE(show_online, 0) = 0 AND ${SELLABLE_SQL}${scope.clause}) AS to_list,
       (SELECT COUNT(*) FROM products
        WHERE _deleted = 0 AND COALESCE(show_online, 0) = 0 AND ${CONTROLLED_SQL}${scope.clause}) AS controlled,
       (SELECT ${LISTING_SLOTS_SQL} FROM products
        WHERE _deleted = 0 AND show_online = 1 AND ${SELLABLE_SQL}${scope.clause}) AS listed`,
    [...scope.params, ...scope.params, ...scope.params],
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
    `SELECT ${LISTING_SLOTS_SQL} AS listed FROM products WHERE _deleted = 0 AND show_online = 1 AND ${SELLABLE_SQL}${scope.clause}`,
    scope.params,
  );
  return Number(rows[0]?.listed ?? 0);
}

export async function getListedVariantGroups(): Promise<string[]> {
  return Array.from(await listedGroups(storeScope()));
}
