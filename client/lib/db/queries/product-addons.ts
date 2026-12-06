import {
  getActiveStoreId,
  insert,
  isInTransaction,
  query,
  softDelete,
  transaction,
  update,
} from "@/lib/db/local-database";
import type { ProductWithStockRow } from "@/lib/types/product";

export interface ProductAddonLink {
  id: string;
  store_id: string | null;
  parent_product_id: string;
  addon_product_id: string;
  price_override: number | null;
  sort_order: number;
}

export interface ResolvedProductAddon extends ProductAddonLink {
  addon_name: string;
  addon_strength: string | null;
  addon_selling_price: number;
  effective_price: number;
  addon_track_stock: boolean;
  addon_default_cost_price?: number | null;
  addon_is_available: boolean;
  addon_stock: number;
}

export interface ProductAddonInput {
  addon_product_id: string;
  price_override: number | null;
  sort_order?: number;
}

type RawJoinedAddonRow = ProductAddonLink & {
  addon_name: string;
  addon_strength: string | null;
  addon_selling_price: number | null;
  addon_track_stock: number | null;
  addon_default_cost_price: number | null;
  addon_is_available: number | null;
  addon_stock: number | null;
};

type ExistingAddonLinkRow = {
  id: string;
  addon_product_id: string;
  price_override: number | null;
  sort_order: number | null;
  _deleted: number | null;
};

function mapResolvedAddon(row: RawJoinedAddonRow): ResolvedProductAddon {
  const sellingPrice = Number(row.addon_selling_price ?? 0);
  const priceOverride =
    row.price_override === null || row.price_override === undefined
      ? null
      : Number(row.price_override);

  return {
    id: row.id,
    store_id: row.store_id ?? null,
    parent_product_id: row.parent_product_id,
    addon_product_id: row.addon_product_id,
    price_override: priceOverride,
    sort_order: Number(row.sort_order ?? 0),
    addon_name: row.addon_name,
    addon_strength: row.addon_strength ?? null,
    addon_selling_price: sellingPrice,
    effective_price: priceOverride ?? sellingPrice,
    addon_track_stock: row.addon_track_stock !== 0,
    addon_default_cost_price:
      row.addon_default_cost_price !== null && row.addon_default_cost_price !== undefined
        ? Number(row.addon_default_cost_price)
        : null,
    addon_is_available: row.addon_is_available !== 0,
    addon_stock: Number(row.addon_stock ?? 0),
  };
}

export async function getAddonsForParent(
  parentProductId: string,
): Promise<ResolvedProductAddon[]> {
  const storeId = getActiveStoreId();
  const rows = await query<RawJoinedAddonRow>(
    `SELECT pa.id, pa.store_id, pa.parent_product_id, pa.addon_product_id, pa.price_override, pa.sort_order,
            p.name as addon_name, p.strength as addon_strength, p.selling_price as addon_selling_price,
            p.track_stock as addon_track_stock, p.default_cost_price as addon_default_cost_price, p.is_available as addon_is_available,
            (SELECT COALESCE(SUM(sb.quantity), 0)
             FROM stock_batches sb
             WHERE sb.product_id = p.id AND sb._deleted = 0 AND sb.is_active = 1
               AND (sb.expiry_date IS NULL OR sb.expiry_date = '' OR date(sb.expiry_date) > date('now'))) as addon_stock
     FROM product_addons pa
     JOIN products p ON p.id = pa.addon_product_id
     WHERE pa.parent_product_id = ?
       AND pa._deleted = 0
       AND p._deleted = 0
       AND p.is_active = 1
       AND COALESCE(p.is_addon, 0) = 1${storeId ? " AND (p.store_id = ? OR p.store_id IS NULL)" : ""}
     ORDER BY pa.sort_order ASC, p.name ASC`,
    storeId ? [parentProductId, storeId] : [parentProductId],
  );

  return rows.map(mapResolvedAddon);
}

export async function getAllActiveAddonLinksForStore(): Promise<
  Record<string, ResolvedProductAddon[]>
> {
  const storeId = getActiveStoreId();
  const rows = await query<RawJoinedAddonRow>(
    `SELECT pa.id, pa.store_id, pa.parent_product_id, pa.addon_product_id, pa.price_override, pa.sort_order,
            p.name as addon_name, p.strength as addon_strength, p.selling_price as addon_selling_price,
            p.track_stock as addon_track_stock, p.default_cost_price as addon_default_cost_price, p.is_available as addon_is_available,
            (SELECT COALESCE(SUM(sb.quantity), 0)
             FROM stock_batches sb
             WHERE sb.product_id = p.id AND sb._deleted = 0 AND sb.is_active = 1
               AND (sb.expiry_date IS NULL OR sb.expiry_date = '' OR date(sb.expiry_date) > date('now'))) as addon_stock
     FROM product_addons pa
     JOIN products parent ON parent.id = pa.parent_product_id
     JOIN products p ON p.id = pa.addon_product_id
     WHERE pa._deleted = 0
       AND parent._deleted = 0
       AND p._deleted = 0
       AND p.is_active = 1
       AND COALESCE(p.is_addon, 0) = 1${storeId ? " AND (parent.store_id = ? OR parent.store_id IS NULL)" : ""}
     ORDER BY pa.sort_order ASC, p.name ASC`,
    storeId ? [storeId] : [],
  );

  const grouped: Record<string, ResolvedProductAddon[]> = {};
  for (const row of rows) {
    const resolved = mapResolvedAddon(row);
    grouped[resolved.parent_product_id] = [
      ...(grouped[resolved.parent_product_id] ?? []),
      resolved,
    ];
  }
  return grouped;
}

export async function getAvailableAddonProducts(
  excludeProductId?: string,
): Promise<ProductWithStockRow[]> {
  const storeId = getActiveStoreId();
  const params: string[] = [];
  let sql = `SELECT p.*, c.name as category_name,
       (SELECT COALESCE(SUM(sb.quantity), 0)
        FROM stock_batches sb
        WHERE sb.product_id = p.id AND sb._deleted = 0 AND sb.is_active = 1) as stock_quantity
     FROM products p
     LEFT JOIN categories c ON c.id = p.category_id AND c._deleted = 0
     WHERE p._deleted = 0 AND p.is_active = 1 AND COALESCE(p.is_addon, 0) = 1`;
  if (storeId) {
    sql += " AND (p.store_id = ? OR p.store_id IS NULL)";
    params.push(storeId);
  }
  if (excludeProductId) {
    sql += " AND p.id != ?";
    params.push(excludeProductId);
  }
  sql += " ORDER BY p.name ASC";

  return query<ProductWithStockRow>(sql, params);
}

export interface AddonParentTemplate {
  id: string;
  name: string;
  strength: string | null;
  addon_count: number;
}

export async function getAddonParentTemplates(
  excludeProductId?: string,
): Promise<AddonParentTemplate[]> {
  const storeId = getActiveStoreId();
  const params: (string | number)[] = [];
  let sql = `
    SELECT p.id, p.name, p.strength, COUNT(pa.id) as addon_count
    FROM product_addons pa
    INNER JOIN products p ON p.id = pa.parent_product_id
    WHERE pa._deleted = 0
      AND p._deleted = 0
      AND COALESCE(p.is_addon, 0) = 0`;
  if (storeId) {
    sql += " AND (p.store_id = ? OR p.store_id IS NULL)";
    params.push(storeId);
  }
  if (excludeProductId) {
    sql += " AND p.id != ?";
    params.push(excludeProductId);
  }
  sql += " GROUP BY p.id, p.name, p.strength ORDER BY p.name ASC";
  return query<AddonParentTemplate>(sql, params);
}

export async function hasActiveChildAddons(productId: string): Promise<boolean> {
  const rows = await query<{ id: string }>(
    "SELECT id FROM product_addons WHERE parent_product_id = ? AND _deleted = 0 LIMIT 1",
    [productId],
  );
  return rows.length > 0;
}

function normalizeAddonInputs(
  parentProductId: string,
  addons: ProductAddonInput[],
): { addon_product_id: string; price_override: number | null; sort_order: number }[] {
  const deduped = new Map<string, { addon_product_id: string; price_override: number | null; sort_order: number }>();
  addons.forEach((entry, idx) => {
    if (!entry.addon_product_id || entry.addon_product_id === parentProductId) return;
    deduped.set(entry.addon_product_id, {
      addon_product_id: entry.addon_product_id,
      price_override:
        entry.price_override === null || entry.price_override === undefined
          ? null
          : Number(entry.price_override),
      sort_order: entry.sort_order ?? idx,
    });
  });

  return Array.from(deduped.values()).map((entry, idx) => ({
    ...entry,
    sort_order: entry.sort_order ?? idx,
  }));
}

export async function saveProductAddonsForParent(
  parentProductId: string,
  addons: ProductAddonInput[],
  options?: { storeId?: string; correlationId?: string },
): Promise<void> {
  const desired = normalizeAddonInputs(parentProductId, addons);

  const run = async () => {
    const existingRows = await query<ExistingAddonLinkRow>(
      "SELECT id, addon_product_id, price_override, sort_order, _deleted FROM product_addons WHERE parent_product_id = ?",
      [parentProductId],
    );
    const existingByAddon = new Map<string, ExistingAddonLinkRow>();
    for (const row of existingRows) {
      existingByAddon.set(row.addon_product_id, row);
    }

    const desiredIds = new Set(desired.map((entry) => entry.addon_product_id));

    for (const entry of desired) {
      const existing = existingByAddon.get(entry.addon_product_id);
      if (existing) {
        const currentOverride =
          existing.price_override === null || existing.price_override === undefined
            ? null
            : Number(existing.price_override);
        const currentSort = Number(existing.sort_order ?? 0);
        const needsUpdate =
          existing._deleted === 1 ||
          currentOverride !== entry.price_override ||
          currentSort !== entry.sort_order;

        if (needsUpdate) {
          await update(
            "product_addons",
            existing.id,
            {
              price_override: entry.price_override,
              sort_order: entry.sort_order,
              _deleted: 0,
            },
            { ...options, skipAudit: true },
          );
        }
      } else {
        await insert(
          "product_addons",
          {
            parent_product_id: parentProductId,
            addon_product_id: entry.addon_product_id,
            price_override: entry.price_override,
            sort_order: entry.sort_order,
            _deleted: 0,
          },
          { ...options, skipAudit: true },
        );
      }
    }

    for (const row of existingRows) {
      if (row._deleted !== 1 && !desiredIds.has(row.addon_product_id)) {
        await softDelete("product_addons", row.id, { ...options, skipAudit: true });
      }
    }
  };

  if (isInTransaction()) {
    await run();
  } else {
    await transaction(run);
  }
}

export async function copyAddonsToCategory(
  sourceProductId: string,
  categoryId: string,
  options?: { storeId?: string; sourceAddons?: ProductAddonInput[] },
): Promise<number> {
  if (!categoryId) return 0;

  const addonsToCopy: ProductAddonInput[] = options?.sourceAddons
    ? options.sourceAddons
    : (await getAddonsForParent(sourceProductId)).map((a) => ({
        addon_product_id: a.addon_product_id,
        price_override: a.price_override,
        sort_order: a.sort_order,
      }));

  const storeId = options?.storeId ?? getActiveStoreId();
  const targets = await query<{ id: string }>(
    `SELECT id FROM products
     WHERE category_id = ?
       AND id != ?
       AND _deleted = 0
       AND COALESCE(is_addon, 0) = 0${storeId ? " AND (store_id = ? OR store_id IS NULL)" : ""}`,
    storeId ? [categoryId, sourceProductId, storeId] : [categoryId, sourceProductId],
  );

  if (targets.length === 0) return 0;

  await transaction(async () => {
    for (const target of targets) {
      await saveProductAddonsForParent(target.id, addonsToCopy, options);
    }
  });

  return targets.length;
}
