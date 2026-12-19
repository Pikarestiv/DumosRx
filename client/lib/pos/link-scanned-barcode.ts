import { getActiveStoreId, query, update } from "@/lib/db/local-database";

export class BarcodeInUseError extends Error {
  constructor(readonly productName: string) {
    super(`This barcode already belongs to "${productName}".`);
    this.name = "BarcodeInUseError";
  }
}

export async function linkBarcodeToProduct(productId: string, rawCode: string): Promise<void> {
  const code = rawCode.trim();
  if (!code) throw new Error("A barcode is required.");
  const storeId = getActiveStoreId();
  const clash = await query<{ name: string }>(
    `SELECT name FROM products
     WHERE _deleted = 0 AND id != ? AND LOWER(TRIM(barcode)) = LOWER(?)${storeId ? " AND (store_id = ? OR store_id IS NULL)" : ""}
     LIMIT 1`,
    storeId ? [productId, code, storeId] : [productId, code],
  );
  if (clash[0]) throw new BarcodeInUseError(clash[0].name);
  await update("products", productId, { barcode: code });
}
