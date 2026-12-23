import { query } from "@/lib/db/core";
import { NEEDS_ATTRIBUTION_STATUS, UNIT_ATTRIBUTION_MOVEMENT_TYPE } from "./inventory-units-attribution";

export interface OpenShortfall {
  id: string;
  quantity: number;
  remaining: number;
  movement_date: string | null;
}

export interface UnitSaleExit {
  id: string;
  reference_id: string | null;
  movement_date: string | null;
}

export async function openShortfalls(productId: string, storeId: string | null): Promise<OpenShortfall[]> {
  const rows = await query<{ id: string; quantity: number; movement_date: string | null; attributed: number }>(
    `SELECT m.id, m.quantity, m.movement_date,
            (SELECT COUNT(*) FROM stock_movements a WHERE a.reference_id = m.id AND a.movement_type = ? AND a.inventory_unit_id IS NOT NULL AND a._deleted = 0) AS attributed
       FROM stock_movements m
      WHERE m.product_id = ? AND m.status = ? AND m._deleted = 0 AND (? IS NULL OR m.store_id = ? OR m.store_id IS NULL)
      ORDER BY m.movement_date`,
    [UNIT_ATTRIBUTION_MOVEMENT_TYPE, productId, NEEDS_ATTRIBUTION_STATUS, storeId, storeId],
  );
  return rows.map((r) => ({ id: r.id, quantity: Number(r.quantity), movement_date: r.movement_date, remaining: Math.abs(Number(r.quantity)) - Number(r.attributed) }));
}

export async function saleExitsOf(unitId: string): Promise<UnitSaleExit[]> {
  return query<UnitSaleExit>(
    `SELECT id, reference_id, movement_date FROM stock_movements WHERE inventory_unit_id = ? AND movement_type = 'sale' AND _deleted = 0 ORDER BY movement_date`,
    [unitId],
  );
}
