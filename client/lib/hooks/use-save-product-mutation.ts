import { useMutation } from "@tanstack/react-query";
import { getActiveStoreId, insert, query, transaction, update } from "@/lib/db/local-database";
import { hasActiveChildAddons, saveProductAddonsForParent } from "@/lib/db/queries/product-addons";
import { getCategoryByName } from "@/lib/db/queries/products";
import type { NewProductPayload } from "@/lib/types/product";

interface SaveProductParams {
  payload: NewProductPayload;
}

// Extracted out of the useMutation call so it can be exercised directly in a test against a real database (no React/QueryClient tree required)…
// Rationale: docs/CLIENT_LIB_COMMENTS.md#hooks-use-save-product-mutation-ts-L10
export class StockTrackingBlockedError extends Error {
  constructor() {
    super("An item can only be switched to not counted once no stock is on hand.");
  }
}

async function hasTrackedStockOnHand(productId: string): Promise<boolean> {
  const rows = await query<{ track_stock: number | null; on_hand: number }>(
    `SELECT p.track_stock,
       (SELECT COALESCE(SUM(quantity), 0) FROM stock_batches WHERE product_id = p.id AND is_active = 1 AND _deleted = 0) AS on_hand
     FROM products p WHERE p.id = ?`,
    [productId],
  );
  return !!rows[0] && rows[0].track_stock !== 0 && Number(rows[0].on_hand) > 0;
}

export class AddonConflictError extends Error {
  constructor(message = "Remove linked add-ons before marking this item as an add-on.") {
    super(message);
    this.name = "AddonConflictError";
  }
}

export async function saveProductToLocalDb(payload: NewProductPayload) {
  const existingRows = payload.id
    ? await query<{ id: string }>("SELECT id FROM products WHERE id = ? AND _deleted = 0 LIMIT 1", [
        payload.id,
      ])
    : [];
  const isEditing = existingRows.length > 0;

  const storeId = getActiveStoreId();
  let storeType: string | null = null;
  if (storeId) {
    const storeRows = await query<{ store_type: string | null }>(
      "SELECT store_type FROM stores WHERE id = ? LIMIT 1",
      [storeId],
    );
    storeType = storeRows[0]?.store_type ?? null;
  }
  const allowsAddons = storeType === null || storeType === "restaurant";
  const isPharmacy = storeType === "pharmacy";

  const localPayload: NewProductPayload = { ...payload };
  const addonsPayload = localPayload.addons;
  delete localPayload.addons;
  localPayload.is_addon = allowsAddons && localPayload.is_addon === 1 ? 1 : null;
  if (isPharmacy && localPayload.track_stock === 0) {
    localPayload.track_stock = null;
  }
  if ("default_cost_price" in localPayload) {
    const rawCost = localPayload.default_cost_price;
    const numericCost = rawCost === null || rawCost === undefined ? NaN : Number(rawCost);
    localPayload.default_cost_price =
      Number.isFinite(numericCost) && numericCost >= 0 ? numericCost : null;
  }
  if ("max_stock_level" in localPayload) {
    const max = localPayload.max_stock_level;
    localPayload.max_stock_level = Number.isInteger(max) && (max as number) >= 0 ? max : null;
  }

  if ("variant_group" in localPayload) {
    localPayload.variant_group = localPayload.variant_group?.trim().toLowerCase() || null;
  }
  if (isEditing && localPayload.track_stock === 0 && (await hasTrackedStockOnHand(payload.id as string))) {
    throw new StockTrackingBlockedError();
  }
  if (localPayload.is_addon === 1 && (addonsPayload?.length ?? 0) > 0) {
    throw new AddonConflictError();
  }
  if (
    localPayload.is_addon === 1 &&
    isEditing &&
    addonsPayload === undefined &&
    (await hasActiveChildAddons(payload.id as string))
  ) {
    throw new AddonConflictError();
  }

  await transaction(async () => {
    if (payload.category_id) {
      const categoryName = payload.category_id.trim();
      const categoryId = await getCategoryByName(categoryName);
      if (categoryId) {
        localPayload.category_id = categoryId;
      } else {
        const newId = crypto.randomUUID();
        await insert("categories", {
          id: newId,
          name: categoryName,
          is_active: 1,
          created_at: new Date().toISOString(),
        });
        localPayload.category_id = newId;
      }
    } else {
    // sql.js's bind() throws ("tried to bind a value of an unknown type (undefined)") on a JS `undefined` parameter — it only accepts null for a m…
    // Rationale: docs/CLIENT_LIB_COMMENTS.md#line-hooks-use-save-product-mutation-ts-L36
      localPayload.category_id = null;
    }

    let productId: string;
    if (isEditing) {
      const id = localPayload.id as string;
      delete localPayload.id;
      await update("products", id, localPayload);
      productId = id;
    } else {
      productId = await insert("products", localPayload);
    }

    if (allowsAddons && Array.isArray(addonsPayload)) {
      await saveProductAddonsForParent(productId, addonsPayload);
    }

    if (localPayload.is_addon === 1 && (await hasActiveChildAddons(productId))) {
      throw new AddonConflictError();
    }
  });

  return { isEditing };
}

export function useSaveProductMutation() {
  return useMutation({
    mutationFn: ({ payload }: SaveProductParams) => saveProductToLocalDb(payload),
  });
}
