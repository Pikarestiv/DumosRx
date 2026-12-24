import { useQuery } from "@tanstack/react-query";
import { useStore } from "@/lib/context/store-context";
import { getActiveStoreId, query } from "@/lib/db/core";

async function hasUnitTrackedProducts(storeId: string | null): Promise<boolean> {
  const rows = await query<{ found: number }>(
    `SELECT 1 AS found FROM products WHERE unit_tracking IN ('imei', 'serial') AND _deleted = 0${storeId ? " AND store_id = ?" : ""} LIMIT 1`,
    storeId ? [storeId] : [],
  ).catch(() => []);
  return rows.length > 0;
}

export function useSupportsDeviceTracking(): boolean {
  const { storeType } = useStore();
  const storeId = getActiveStoreId();
  const needsLookup = storeType !== "restaurant" && storeType !== "electronics";
  const { data: hasTracked = false } = useQuery({
    queryKey: ["products", "unit-tracked-exists", storeId],
    queryFn: () => hasUnitTrackedProducts(storeId),
    enabled: needsLookup,
    meta: { tables: ["products"] },
  });
  if (storeType === "restaurant") return false;
  return storeType === "electronics" || hasTracked;
}
