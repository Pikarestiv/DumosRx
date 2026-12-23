import type { UnitState } from "@/lib/db/queries/inventory-units-state";

export function deviceIdentifier(u: Pick<UnitState, "imei_1" | "imei_2" | "serial_number">): string {
  if (u.imei_1) return u.imei_2 ? `IMEI ${u.imei_1} / ${u.imei_2}` : `IMEI ${u.imei_1}`;
  return `S/N ${u.serial_number ?? "?"}`;
}

// Why a device can't be sold right now, in the words the till shows (device-tracking design 6.3 and 10).
export function deviceBlockReason(u: UnitState, pickedBy: "scan" | "list"): string | null {
  if (u.identity === "pending") return "Waiting for cloud check";
  if (u.identity === "conflict") return "Under review: this number is recorded twice";
  if (u.stock === "sold" || u.stock === "sold_twice") return "Already sold";
  if (u.stock === "transferred") return "Transferred to another branch";
  if (!u.live) return "Not in stock";
  if (u.unconfirmed && pickedBy === "list") return "Not confirmed at count; scan the device to sell";
  return null;
}
