import { useMutation } from "@tanstack/react-query";
import { insert, query, update } from "@/lib/db/local-database";
import { getCategoryByName } from "@/lib/db/queries/products";
import type { NewProductPayload } from "@/lib/types/product";

interface SaveProductParams {
  payload: NewProductPayload;
}

// Extracted out of the useMutation call so it can be exercised directly in a test against a real database (no React/QueryClient tree required)…
// Rationale: docs/CLIENT_LIB_COMMENTS.md#hooks-use-save-product-mutation-ts-L10
export class StockTrackingBlockedError extends Error {
  constructor() {
    super("Stock tracking can only be turned off when no stock is on hand.");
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

export async function saveProductToLocalDb(payload: NewProductPayload) {
  const isEditing = !!payload.id;

  const localPayload: NewProductPayload = { ...payload };
  delete localPayload.is_addon;
  if ("variant_group" in localPayload) {
    localPayload.variant_group = localPayload.variant_group?.trim().toLowerCase() || null;
  }
  if (isEditing && localPayload.track_stock === 0 && (await hasTrackedStockOnHand(payload.id as string))) {
    throw new StockTrackingBlockedError();
  }

  // Resolve category string to UUID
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

  if (isEditing) {
    const id = localPayload.id as string;
    delete localPayload.id;
    await update("products", id, localPayload);
  } else {
    await insert("products", localPayload);
  }

  return { isEditing };
}

export function useSaveProductMutation() {
  return useMutation({
    mutationFn: ({ payload }: SaveProductParams) => saveProductToLocalDb(payload),
  });
}
