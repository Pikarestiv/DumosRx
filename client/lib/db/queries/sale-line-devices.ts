import { query } from "@/lib/db/core";

export interface SaleLineDevice {
  id: string;
  label: string;
  out: boolean;
}

// The devices a sale line sold: labels for receipts and reprints, ids for per-device returns (device-tracking design 6.3 step 7, 6.5).
export async function attachDeviceIdentifiers<T extends { product_id: string; device_identifiers?: string | null; devices?: SaleLineDevice[] }>(rows: T[], saleId: string): Promise<T[]> {
  try {
    const devices = await query<{ id: string; product_id: string; label: string; on_hand: number }>(
      `SELECT u.id, dm.product_id, CASE WHEN u.imei_1 IS NOT NULL THEN 'IMEI ' || u.imei_1 ELSE 'S/N ' || u.serial_number END AS label,
              1 + COALESCE((SELECT SUM(m.quantity) FROM stock_movements m WHERE m.inventory_unit_id = u.id AND m._deleted = 0), 0) AS on_hand
         FROM stock_movements dm JOIN inventory_units u ON u.id = dm.inventory_unit_id
        WHERE dm.reference_id = ? AND dm.movement_type = 'sale' AND dm._deleted = 0`,
      [saleId],
    );
    for (const row of rows) {
      const mine = devices.filter((d) => d.product_id === row.product_id);
      if (mine.length === 0) continue;
      row.device_identifiers = mine.map((d) => d.label).join(", ");
      row.devices = mine.map((d) => ({ id: d.id, label: d.label, out: Number(d.on_hand) <= 0 }));
    }
  } catch {
    return rows;
  }
  return rows;
}
