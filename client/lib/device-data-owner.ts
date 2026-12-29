import { apiClient } from "@/lib/api/client";
import { withNetworkRetry } from "@/lib/api/retry-on-network-error";
import { query } from "@/lib/db/core";
import { getLocalStores } from "@/lib/db/queries/setup";
import type { StoreOption } from "@/lib/types/store";

export function deviceDataBelongsToAccount(localStores: StoreOption[], accountStores: Pick<StoreOption, "id">[]): boolean {
  return localStores.length === 0 || localStores.some((local) => accountStores.some((store) => store.id === local.id));
}

/** The device's stores when none of them is the signing-in account's (owned, its staff store, or never pushed yet); empty when its data can stay. */
export async function localStoresOutsideAccount(token: string, accountStoreId?: string | null): Promise<StoreOption[]> {
  const localStores = await getLocalStores();
  if (localStores.length === 0) return [];
  const [accountStores, neverPushed] = await Promise.all([
    withNetworkRetry(() => apiClient.getStores(token)),
    query<{ id: string }>("SELECT record_id AS id FROM _sync_queue WHERE table_name = 'stores' AND operation = 'INSERT'"),
  ]);
  const claimable = [...accountStores, ...neverPushed, ...(accountStoreId ? [{ id: accountStoreId }] : [])];
  return deviceDataBelongsToAccount(localStores, claimable) ? [] : localStores;
}
