import { getActiveStoreId, getCurrentUserId } from "./db/core";

export function resource<K extends readonly unknown[]>(queryKey: K, tables: string[]) {
  return {
    queryKey: [...queryKey, getActiveStoreId(), getCurrentUserId()] as const,
    meta: { tables },
  };
}
