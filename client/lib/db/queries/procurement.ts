import { query, update } from "@/lib/db/local-database";
import { getActiveStoreId } from "@/lib/db/core";
import { TRACKS_STOCK_SQL } from "@/lib/db/queries/track-stock-sql";
import {
  conflictTouchedField,
  getUnresolvedConflicts,
  resolveConflictsById,
} from "@/lib/db/sync-engine/conflict-log";

export interface POVendor {
  id: string;
  name: string;
}

export interface POProduct {
  id: string;
  name: string;
  bulk_unit: string;
  base_unit: string;
  units_per_bulk: number;
  cost_price: number;
  stock_quantity: number;
  selling_price: number | null;
  reorder_level?: number | null;
  stock_owed?: number;
  generic_name?: string | null;
  manufacturer?: string | null;
  strength?: string | null;
  dosage_form?: string | null;
  barcode?: string | null;
}

export interface FullVendor {
  id: string;
  name: string;
  contact_person: string;
  email: string;
  phone: string;
  address: string;
  payment_terms: string;
}

export async function getActiveSuppliersForPO() {
  const storeId = getActiveStoreId();
  return query<POVendor>(
    `SELECT id, name FROM suppliers WHERE _deleted = 0${storeId ? " AND store_id = ?" : ""}`,
    storeId ? [storeId] : [],
  );
}

export async function getAllVendors() {
  const storeId = getActiveStoreId();
  return query<FullVendor>(
    `SELECT * FROM suppliers WHERE _deleted = 0${storeId ? " AND store_id = ?" : ""} ORDER BY name ASC`,
    storeId ? [storeId] : [],
  );
}

// Promotes any leftover "draft" purchase orders to "pending" - a status this app no longer creates, but old local rows (or rows from a device…
// Rationale: docs/CLIENT_LIB_COMMENTS.md#db-queries-procurement-ts-L59
export async function promoteDraftPurchaseOrdersToPending() {
  const storeId = getActiveStoreId();
  const drafts = await query<{ id: string }>(
    `SELECT id FROM purchase_orders WHERE status = 'draft' AND (_deleted = 0 OR _deleted IS NULL)${storeId ? " AND store_id = ?" : ""}`,
    storeId ? [storeId] : [],
  );
  for (const draft of drafts) {
    try {
      await update("purchase_orders", draft.id, { status: "pending" });
    } catch (err) {
      console.error(`[DB] Failed to promote draft PO ${draft.id} to pending`, err);
    }
  }
}

export async function getActiveProductsForPO() {
  const storeId = getActiveStoreId();
  return query<POProduct>(
    `SELECT p.id, p.name, p.bulk_unit, p.base_unit, p.units_per_bulk, p.selling_price,
       p.generic_name, p.manufacturer, p.strength, p.dosage_form, p.reorder_level, p.barcode,
       COALESCE(
         (SELECT cost_price FROM stock_batches WHERE product_id = p.id AND _deleted = 0 AND is_active = 1 AND cost_price > 0 AND COALESCE(batch_number, '') NOT LIKE 'ADJ-%' ORDER BY created_at DESC, rowid DESC LIMIT 1),
         (SELECT SUM(cost_price * quantity) * 1.0 / NULLIF(SUM(quantity), 0) FROM stock_batches WHERE product_id = p.id AND _deleted = 0 AND is_active = 1 AND quantity > 0),
         0
       ) as cost_price,
       COALESCE((SELECT SUM(quantity) FROM stock_batches WHERE product_id = p.id AND _deleted = 0 AND is_active = 1), 0) as stock_quantity
     FROM products p
     WHERE p._deleted = 0 AND ${TRACKS_STOCK_SQL("p")}${storeId ? " AND p.store_id = ?" : ""}
     ORDER BY p.name ASC`,
    storeId ? [storeId] : [],
  );
}

export interface DroppedReceiptSignal {
  conflictIds: number[];
  lineCount: number;
  detectedAt: string;
}

// A-26: a stale device's legitimate second partial receipt derives the same deterministic ids as the first, so the server collapses its stock…
// Rationale: docs/CLIENT_LIB_COMMENTS.md#db-queries-procurement-ts-L99
export async function getDroppedReceiptSignal(
  purchaseOrderId: string,
): Promise<DroppedReceiptSignal | null> {
  const items = await query<{ id: string }>(
    "SELECT id FROM purchase_order_items WHERE po_id = ?",
    [purchaseOrderId],
  );
  const conflicts = await getUnresolvedConflicts(
    "purchase_order_items",
    items.map((item) => item.id),
  );
  const receiptConflicts = conflicts.filter((conflict) =>
    conflictTouchedField(conflict, "quantity_received"),
  );
  if (receiptConflicts.length === 0) return null;

  return {
    conflictIds: receiptConflicts.map((conflict) => conflict.id),
    lineCount: new Set(receiptConflicts.map((conflict) => conflict.record_id)).size,
    detectedAt: receiptConflicts[receiptConflicts.length - 1].detected_at,
  };
}

export async function dismissDroppedReceiptSignal(conflictIds: number[]): Promise<void> {
  await resolveConflictsById(conflictIds);
}
