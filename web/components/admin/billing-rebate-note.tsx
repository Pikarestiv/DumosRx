import type { AdminBillingTransaction } from "@/lib/types/admin";

export function BillingRebateNote({ txn }: { txn: Pick<AdminBillingTransaction, "amount" | "rebate" | "rebate_reason"> }) {
  if (!txn.rebate) return null;

  return (
    <p className="text-xs font-medium text-amber-600 dark:text-amber-400">
      Paid {txn.amount} · Rebate {txn.rebate}
      {txn.rebate_reason ? ` (${txn.rebate_reason})` : ""}
    </p>
  );
}
