import { apiClient } from "@/lib/api/client";
import { withNetworkRetry } from "@/lib/api/retry-on-network-error";
import { query } from "@/lib/db/core";
import { getLocalStores } from "@/lib/db/queries/setup";
import type { StoreOption } from "@/lib/types/store";

export function deviceDataBelongsToAccount(localStores: StoreOption[], accountStores: Pick<StoreOption, "id">[]): boolean {
  return localStores.length === 0 || localStores.some((local) => accountStores.some((store) => store.id === local.id));
}

export const CANNOT_VERIFY_ACCOUNT_MESSAGE =
  "Couldn't check this account against the data on this device. Connect to the internet and try again.";

/** The device's stores when none of them is the signing-in account's (its own store, never pushed yet, or owned); empty when its data can stay. Throws CANNOT_VERIFY_ACCOUNT_MESSAGE when only `GET /stores` could tell and it failed. */
export async function localStoresOutsideAccount(token: string, accountStoreId?: string | null): Promise<StoreOption[]> {
  const localStores = await getLocalStores();
  if (localStores.length === 0) return [];
  const neverPushed = await query<{ id: string }>(
    "SELECT record_id AS id FROM _sync_queue WHERE table_name = 'stores' AND operation = 'INSERT'",
  );
  if (deviceDataBelongsToAccount(localStores, [...neverPushed, ...(accountStoreId ? [{ id: accountStoreId }] : [])])) return [];
  const accountStores = await withNetworkRetry(() => apiClient.getStores(token)).catch(() => {
    throw new Error(CANNOT_VERIFY_ACCOUNT_MESSAGE);
  });
  return deviceDataBelongsToAccount(localStores, accountStores) ? [] : localStores;
}
