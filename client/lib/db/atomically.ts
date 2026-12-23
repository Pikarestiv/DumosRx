import { isInTransaction, transaction } from "@/lib/db/core";

export function atomically<T>(fn: () => Promise<T>): Promise<T> {
  return isInTransaction() ? fn() : transaction(fn);
}
