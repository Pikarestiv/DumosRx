import { query } from "@/lib/db/core";
import { atomically } from "@/lib/db/atomically";
import { insert } from "@/lib/db/base-helpers";
import { getBatchesForProduct, productTracksStock } from "@/lib/db/queries/inventory";
import {
  newSaleStockPlanContext,
  planSaleItemStock,
  withPlannedQuantity,
  type SaleStockPlanContext,
} from "@/lib/db/queries/inventory-sale-stock";
import { getLastPurchaseCost } from "@/lib/db/queries/products";
import { APP_VERSION } from "@/lib/constants";
import type { StoreType } from "@/lib/constants/store-types";
import type { FulfilmentSnapshot, OnlineOrder, SnapshotRow } from "@/lib/types/online-order";
import { saleLineLabel } from "@/lib/utils/sale-line-label";
import { orderParentLinesFirst } from "@/lib/utils/sale-lines-hierarchy";
import { generateId } from "@/lib/db/core";
import type { SaleUnitPick } from "@/lib/db/queries/inventory-sale-units";
import { getUnitStates } from "@/lib/db/queries/inventory-units-state";

export const SNAPSHOT_SCHEMA_VERSION = 1;

export const onlineTransactionNumber = (orderId: string) => `ONL-${orderId}`;

export interface OnlineOrderUnitPick extends SaleUnitPick {
  confirmedByUserId?: string | null;
}

export interface PlanOnlineOrderSaleParams {
  order: OnlineOrder;
  saleId: string;
  storeId: string;
  cashierId: string | null;
  recordShortfallAsOwed?: boolean;
  storeType: StoreType;
  /** Devices per order line id, for unit-tracked products. */
  unitPicks?: Record<string, OnlineOrderUnitPick[]>;
}

export class SnapshotRecordsMissingError extends Error {
  constructor() {
    super("This till hasn't received the stock records yet. Sync and try again.");
    this.name = "SnapshotRecordsMissingError";
  }
}

async function lineCostPrice(item: OnlineOrder["items"][number], ctx: SaleStockPlanContext): Promise<number | null> {
  if (await productTracksStock(item.product_id)) {
    const batches = withPlannedQuantity(await getBatchesForProduct(item.product_id), ctx, true);
    const totalQty = batches.reduce((sum, b) => sum + b.quantity, 0);
    return totalQty > 0
      ? batches.reduce((sum, b) => sum + (b.cost_price || 0) * b.quantity, 0) / totalQty
      : getLastPurchaseCost(item.product_id);
  }
  const rows = await query<{ default_cost_price: number | null }>(
    "SELECT default_cost_price FROM products WHERE id = ? LIMIT 1",
    [item.product_id],
  );
  if (rows.length > 0) return rows[0].default_cost_price != null ? Number(rows[0].default_cost_price) : null;
  const fromOrder = item.product?.default_cost_price;
  return fromOrder != null && fromOrder !== "" ? Number(fromOrder) : null;
}

// Reads only. Every row the sale will write, ids included, so any till can replay it identically.
export async function planOnlineOrderSale(p: PlanOnlineOrderSaleParams): Promise<FulfilmentSnapshot> {
  const { order, saleId, storeId, cashierId } = p;
  const createdAt = new Date().toISOString();
  const ctx = newSaleStockPlanContext();
  const snapshot: FulfilmentSnapshot = {
    schema_version: SNAPSHOT_SCHEMA_VERSION,
    app_version: APP_VERSION,
    order_id: order.id,
    planned_at: createdAt,
    sale: {
      id: saleId,
      transaction_number: onlineTransactionNumber(order.id),
      store_id: storeId,
      customer_id: null,
      user_id: cashierId,
      cashier_id: cashierId,
      prescription_id: null,
      subtotal: Number(order.total_amount),
      tax_amount: 0,
      tax_percentage: 0,
      discount_total: 0,
      discount_percentage: 0,
      discount_amount: 0,
      discount_type: "fixed",
      total_amount: Number(order.total_amount),
      amount_paid: Number(order.total_amount),
      change_given: 0,
      payment_method: order.payment_method,
      payment_details: null,
      payment_status: "completed",
      transaction_date: null,
      notes: order.customer_name ? `Online order - ${order.customer_name}` : "Online order",
      points_earned: 0,
      points_redeemed: 0,
      receipt_printed: 0,
      is_reseller_sale: 0,
      markup_type: "reseller",
      reseller_commission_percentage: 0,
      reseller_commission_amount: 0,
      reseller_markup_amount: 0,
      reseller_commission_redeemed: 0,
      reseller_commission_redeemed_amount: 0,
      reseller_commission_claim_type: null,
      reseller_commission_redeemed_at: null,
      reseller_commission_redeemed_by: null,
      reseller_commission_owed_back: null,
      created_at: createdAt,
    },
    sale_items: [],
    sale_item_batches: [],
    stock_movements: [],
    sale_services: [],
    stock_batches: [],
    device_picks: [],
  };

  const saleItemIdFor = new Map<string, string>();
  for (const item of orderParentLinesFirst(order.items, (i) => i.parent_line_id)) {
    const { saleItemId, rows } = await planSaleItemStock({
      saleId,
      storeId,
      productId: item.product_id,
      quantity: Number(item.quantity),
      unitPrice: Number(item.unit_price),
      costPrice: await lineCostPrice(item, ctx),
      subtotal: Number(item.subtotal),
      cashierId,
      recordShortfallAsOwed: p.recordShortfallAsOwed,
      productName: item.product ? saleLineLabel(item.product.name, item.product.strength, p.storeType) : null,
      parentLineId: item.parent_line_id ? saleItemIdFor.get(item.parent_line_id) ?? null : null,
      units: p.unitPicks?.[item.id],
    }, ctx);
    saleItemIdFor.set(item.id, saleItemId);
    for (const { table, row } of rows) snapshot[table].push(row);
  }

  const picks = Object.values(p.unitPicks ?? {}).flat();
  const states = new Map((await getUnitStates(picks.map((u) => u.id))).map((u) => [u.id, u]));
  const devicePicks: SnapshotRow[] = [];
  snapshot.device_picks = devicePicks;
  for (const pick of picks) {
    const unit = states.get(pick.id);
    devicePicks.push({
      inventory_unit_id: pick.id,
      picked_by: pick.pickedBy,
      confirmed_by_user_id: pick.confirmedByUserId ?? null,
      imei_1: unit?.imei_1 ?? null,
      imei_2: unit?.imei_2 ?? null,
      serial_number: unit?.serial_number ?? null,
    });
  }

  for (const line of order.service_items ?? []) {
    snapshot.sale_services.push({
      id: generateId(),
      store_id: storeId,
      sale_id: saleId,
      service_id: line.service_id,
      service_name: line.service?.name || "Service",
      quantity: Number(line.quantity),
      unit_price: Number(line.unit_price),
      total_price: Number(line.subtotal),
      notes: null,
      created_at: createdAt,
    });
  }

  return snapshot;
}

const SNAPSHOT_TABLE_ORDER = ["stock_batches", "sale_items", "sale_item_batches", "stock_movements", "sale_services"] as const;

export class SnapshotDevicesMissingError extends Error {
  constructor() {
    super("This till hasn't received the device records yet. Sync and try again.");
    this.name = "SnapshotDevicesMissingError";
  }
}

async function missingUnitIds(snapshot: FulfilmentSnapshot): Promise<string[]> {
  const ids = [...new Set(snapshot.stock_movements.map((m) => m.inventory_unit_id).filter((v): v is string => typeof v === "string" && v !== ""))];
  if (ids.length === 0) return [];
  const found = new Set((await query<{ id: string }>(`SELECT id FROM inventory_units WHERE id IN (${ids.map(() => "?").join(", ")})`, ids)).map((r) => r.id));
  return ids.filter((id) => !found.has(id));
}

async function missingBatchIds(snapshot: FulfilmentSnapshot): Promise<string[]> {
  const planned = new Set(snapshot.stock_batches.map((b) => String(b.id)));
  const named = new Set<string>();
  for (const table of ["sale_items", "sale_item_batches", "stock_movements"] as const) {
    for (const row of snapshot[table]) {
      const id = row.stock_batch_id;
      if (typeof id === "string" && id && !planned.has(id)) named.add(id);
    }
  }
  if (named.size === 0) return [];
  const ids = [...named];
  const found = await query<{ id: string }>(
    `SELECT id FROM stock_batches WHERE id IN (${ids.map(() => "?").join(", ")})`,
    ids,
  );
  const present = new Set(found.map((r) => r.id));
  return ids.filter((id) => !present.has(id));
}

async function rowExists(table: string, id: unknown): Promise<boolean> {
  const rows = await query<{ id: string }>(`SELECT id FROM ${table} WHERE id = ? LIMIT 1`, [String(id)]);
  return rows.length > 0;
}

// Writes the snapshot's rows verbatim in one transaction. Never re-reads prices, cost, tax, FEFO or settings.
export async function applySalePlan(snapshot: FulfilmentSnapshot): Promise<"applied" | "already_recorded"> {
  const saleId = String(snapshot.sale.id);
  if (await rowExists("sales", saleId)) return "already_recorded";
  if ((await missingBatchIds(snapshot)).length > 0) throw new SnapshotRecordsMissingError();
  if ((await missingUnitIds(snapshot)).length > 0) throw new SnapshotDevicesMissingError();

  return atomically(async () => {
    if (await rowExists("sales", saleId)) return "already_recorded" as const;
    await insert("sales", stripServerKeys(snapshot.sale), { correlationId: saleId });
    for (const table of SNAPSHOT_TABLE_ORDER) {
      for (const row of snapshot[table]) {
        if (table === "stock_batches" && (await rowExists(table, row.id))) continue;
        await insert(table, stripServerKeys(row), { correlationId: saleId });
      }
    }
    return "applied" as const;
  });
}

function stripServerKeys(row: SnapshotRow): SnapshotRow {
  const { updated_at: _u, _version: _v, _synced: _s, _synced_at: _sa, _deleted: _d, ...rest } = row;
  return rest;
}
