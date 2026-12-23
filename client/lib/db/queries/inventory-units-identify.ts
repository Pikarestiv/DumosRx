import { query } from "@/lib/db/core";
import { registerUnits, type UnitTracking } from "./inventory-units-register";
import { unregisteredCapacity } from "./inventory-units-state";
import { looksLikeImei } from "@/lib/units/identifier-normalise";

export class NoUnregisteredStockError extends Error {
  constructor() {
    super("Every unit of this product in stock already has a device registered. Receive or count the new stock first.");
    this.name = "NoUnregisteredStockError";
  }
}

// Identify and sell: register an unknown device mid-sale on the oldest batch with room, as 'pos'. It stays pending until the cloud checks it.
export async function identifyDeviceForSale(params: {
  productId: string;
  tracking: UnitTracking;
  raw: string;
  storeId: string | null;
  cashierId: string | null;
  checkDigitConfirmed?: boolean;
}): Promise<string> {
  const batches = await query<{ id: string }>(
    `SELECT id FROM stock_batches WHERE product_id = ? AND _deleted = 0 AND is_active = 1 AND quantity > 0 ORDER BY created_at, id`,
    [params.productId],
  );
  let batchId: string | null = null;
  for (const b of batches) {
    if ((await unregisteredCapacity(b.id)) > 0) {
      batchId = b.id;
      break;
    }
  }
  if (!batchId) throw new NoUnregisteredStockError();
  const entry = params.tracking === "imei" || looksLikeImei(params.raw)
    ? { imei_1: params.raw, checkDigitConfirmed: params.checkDigitConfirmed }
    : { serial_number: params.raw };
  const [id] = await registerUnits({
    productId: params.productId,
    batchId,
    tracking: params.tracking,
    entries: [entry],
    registeredVia: "pos",
    registeredBy: params.cashierId,
    storeId: params.storeId,
  });
  return id;
}
