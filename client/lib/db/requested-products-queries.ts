import { query, getActiveStoreId } from "./core";
import { insert, update, softDelete } from "./base-helpers";
import {
  mergeRequestedByContactList,
  parseRequestedByContacts,
  REQUESTED_BY_MAX_LENGTH,
  type RequestedCustomerContact,
} from "@/lib/utils/requested-product-contacts";

export type RequestedProductStatus = "pending" | "ordered" | "arrived";

export interface RequestedProduct {
  id: string;
  product_name: string;
  requested_by_customer?: string;
  request_count: number;
  quantity: number;
  notes?: string;
  status: RequestedProductStatus;
  created_at: string;
  updated_at: string;
}

export interface ArrivedCustomerRequestMatch {
  requestId: string;
  productName: string;
  contacts: RequestedCustomerContact[];
  notes: string | null;
  quantityRequested: number;
  status: "pending" | "ordered";
}

export async function logRequestedProduct(
  product_name: string,
  requested_by_customer?: string,
  quantity: number = 1,
  note?: string,
): Promise<string> {
  const storeId = getActiveStoreId();
  const existing = await query<RequestedProduct>(
    `SELECT * FROM requested_products WHERE lower(product_name) = lower(?) AND status = 'pending' AND _deleted = 0${storeId ? " AND store_id = ?" : ""}`,
    storeId ? [product_name, storeId] : [product_name],
  );

  if (existing.length > 0) {
    const record = existing[0];
    const newCount = record.request_count + 1;
    const newCustomerString = mergeRequestedByContactList(
      record.requested_by_customer,
      requested_by_customer,
    );

    let newNotesString = record.notes || "";
    if (note) {
      if (newNotesString) {
        const existingNotes = newNotesString
          .split(" | ")
          .map((s) => s.toLowerCase());
        if (!existingNotes.includes(note.toLowerCase())) {
          newNotesString += ` | ${note}`;
        }
      } else {
        newNotesString = note;
      }
    }

    await update("requested_products", record.id, {
      request_count: newCount,
      quantity: (record.quantity || 0) + quantity,
      requested_by_customer: newCustomerString,
      notes: newNotesString || null,
    });

    return record.id;
  }

  return insert("requested_products", {
    product_name,
    requested_by_customer:
      mergeRequestedByContactList(null, requested_by_customer) || null,
    request_count: 1,
    quantity,
    notes: note || null,
    status: "pending",
  });
}

export async function getRequestedProducts(
  status: RequestedProductStatus | "all" = "pending",
): Promise<RequestedProduct[]> {
  let sql = `SELECT * FROM requested_products WHERE _deleted = 0`;
  const params: string[] = [];

  if (status !== "all") {
    sql += ` AND status = ?`;
    params.push(status);
  }

  const storeId = getActiveStoreId();
  if (storeId) {
    sql += ` AND store_id = ?`;
    params.push(storeId);
  }

  sql += ` ORDER BY request_count DESC, created_at DESC`;

  const rows = await query<RequestedProduct>(sql, params);
  for (const row of rows) {
    if ((row.requested_by_customer?.length ?? 0) <= REQUESTED_BY_MAX_LENGTH) continue;
    const capped = mergeRequestedByContactList(null, row.requested_by_customer);
    await update("requested_products", row.id, { requested_by_customer: capped });
    row.requested_by_customer = capped;
  }
  return rows;
}

export async function markRequestedProductAsOrdered(id: string): Promise<void> {
  await update("requested_products", id, { status: "ordered" });
}

export async function markRequestedProductsArrived(ids: string[]): Promise<void> {
  for (const id of ids) {
    await update("requested_products", id, { status: "arrived" });
  }
}

export async function deleteRequestedProduct(id: string): Promise<void> {
  await softDelete("requested_products", id);
}

function normalizeRequestKey(value?: string | null): string {
  return (value ?? "").trim().replace(/\s+/g, " ").toLowerCase();
}

export async function findArrivedCustomerRequests(
  poId: string,
  receivedItems?: {
    po_item_id: string;
    quantity?: number | string;
    product_id?: string;
  }[],
): Promise<ArrivedCustomerRequestMatch[]> {
  const productIds = new Set<string>();
  let filterItemIds: string[] | null = null;

  if (receivedItems) {
    filterItemIds = [];
    for (const item of receivedItems) {
      const hasPositiveReceipt =
        item.quantity === undefined || Number(item.quantity) > 0;
      if (!hasPositiveReceipt) continue;
      if (item.po_item_id) filterItemIds.push(item.po_item_id);
      if (item.product_id) productIds.add(item.product_id);
    }
    if (filterItemIds.length === 0 && productIds.size === 0) {
      return [];
    }
  }

  if (!filterItemIds || filterItemIds.length > 0) {
    const itemPlaceholders = filterItemIds
      ? ` AND id IN (${filterItemIds.map(() => "?").join(",")})`
      : "";
    const poLines = await query<{ product_id: string }>(
      `SELECT DISTINCT product_id FROM purchase_order_items
       WHERE po_id = ? AND _deleted = 0 AND COALESCE(quantity_received, 0) > 0${itemPlaceholders}`,
      filterItemIds ? [poId, ...filterItemIds] : [poId],
    );
    for (const row of poLines) {
      if (row.product_id) productIds.add(row.product_id);
    }
  }

  if (productIds.size === 0) return [];

  const idList = Array.from(productIds);
  const productRows = await query<{ name: string | null; barcode: string | null }>(
    `SELECT name, barcode FROM products WHERE _deleted = 0 AND id IN (${idList.map(() => "?").join(",")})`,
    idList,
  );
  const receivedNameSet = new Set(
    productRows
      .flatMap((r) => [normalizeRequestKey(r.name), normalizeRequestKey(r.barcode)])
      .filter(Boolean),
  );
  if (receivedNameSet.size === 0) return [];

  const storeId = getActiveStoreId();
  const requests = await query<RequestedProduct>(
    `SELECT * FROM requested_products
     WHERE _deleted = 0
       AND status IN ('pending', 'ordered')${storeId ? " AND (store_id = ? OR store_id IS NULL)" : ""}
     ORDER BY request_count DESC, created_at DESC`,
    storeId ? [storeId] : [],
  );

  const matches: ArrivedCustomerRequestMatch[] = [];
  for (const req of requests) {
    if (!receivedNameSet.has(normalizeRequestKey(req.product_name))) continue;
    const contacts = parseRequestedByContacts(req.requested_by_customer);
    matches.push({
      requestId: req.id,
      productName: req.product_name,
      contacts,
      notes: req.notes ?? null,
      quantityRequested: req.quantity || 1,
      status: req.status === "ordered" ? "ordered" : "pending",
    });
  }

  return matches;
}
