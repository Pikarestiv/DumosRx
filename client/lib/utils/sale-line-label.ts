import type { StoreType } from "@/lib/constants/store-types";

export const SIZE_SEPARATOR = " – ";

export function saleLineLabel(name: string, size: string | null | undefined, storeType: StoreType): string {
  const trimmed = size?.trim();
  if (storeType === "pharmacy" || !trimmed) return name;
  return `${name}${SIZE_SEPARATOR}${trimmed}`;
}

export interface SaleLineNameSource {
  snapshot_name?: string | null;
  live_name?: string | null;
  live_strength?: string | null;
}

export function resolveSaleLineName(row: SaleLineNameSource, storeType: StoreType): string {
  if (row.snapshot_name != null) return row.snapshot_name;
  return saleLineLabel(row.live_name ?? "Unknown Item", row.live_strength, storeType);
}

export function withResolvedSaleLineNames<T extends SaleLineNameSource>(
  rows: T[],
  storeType: StoreType,
): (T & { product_name: string })[] {
  return rows.map((row) => Object.assign(row, { product_name: resolveSaleLineName(row, storeType) }));
}
