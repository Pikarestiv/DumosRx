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

export type DeviceDataVerdict =
  | { kind: "fits" }
  | { kind: "replace"; stores: StoreOption[] }
  | { kind: "upload"; stores: StoreOption[] };

const FITS: DeviceDataVerdict = { kind: "fits" };

/**
 * Whether the device's data can stay under the signing-in account (`fits`), belongs to another account (`replace`),
 * or is only never-pushed stores that would upload into an account that already has stores (`upload`).
 * Throws CANNOT_VERIFY_ACCOUNT_MESSAGE when only `GET /stores` could tell and it failed. See DEC-069, DEC-087, DEC-089.
 */
export async function checkDeviceDataAgainstAccount(token: string, accountStoreId?: string | null): Promise<DeviceDataVerdict> {
  const localStores = await getLocalStores();
  if (localStores.length === 0 || localStores.some((store) => store.id === accountStoreId)) return FITS;
  const accountStores = await withNetworkRetry(() => apiClient.getStores(token)).catch(() => {
    throw new Error(CANNOT_VERIFY_ACCOUNT_MESSAGE);
  });
  if (deviceDataBelongsToAccount(localStores, accountStores)) return FITS;
  const neverPushed = await query<{ id: string }>(
    "SELECT record_id AS id FROM _sync_queue WHERE table_name = 'stores' AND operation = 'INSERT'",
  );
  if (!localStores.every((store) => neverPushed.some((row) => row.id === store.id))) return { kind: "replace", stores: localStores };
  return accountStores.length === 0 && !accountStoreId ? FITS : { kind: "upload", stores: localStores };
}
