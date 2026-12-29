import type { StoreOption } from "@/lib/types/store";

export function deviceDataBelongsToAccount(localStores: StoreOption[], accountStores: StoreOption[]): boolean {
  return localStores.length === 0 || localStores.some((local) => accountStores.some((store) => store.id === local.id));
}
