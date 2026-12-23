import { isInTransaction, transaction } from "@/lib/db/core";

// transaction() queues behind the open one, so calling it from inside a transaction would wait on itself.
export function atomically<T>(fn: () => Promise<T>): Promise<T> {
  return isInTransaction() ? fn() : transaction(fn);
}
