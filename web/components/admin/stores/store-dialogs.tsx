import { Ban, Loader2, Receipt } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { useAdminStoreBillingHistory } from "@/lib/api/admin-hooks-stores";
import { MOBILE_SHEET_DIALOG } from "@/lib/admin/mobile-sheet-dialog";
import { cn } from "@/lib/utils";
import type { AdminStoreSummary } from "@/lib/types/admin";
import { BillingRebateNote } from "@/components/admin/billing-rebate-note";
import { formatDateSafe } from "@/lib/utils/date-utils";

interface SuspendStoreDialogProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  selectedStore: AdminStoreSummary | null;
  handleSuspend: (reason: string) => void;
  isPending: boolean;
}

export function SuspendStoreDialog({
  isOpen,
  onOpenChange,
  selectedStore,
  handleSuspend,
  isPending,
}: SuspendStoreDialogProps) {
  const [reason, setReason] = useState("");
  const [prevIsOpen, setPrevIsOpen] = useState(isOpen);

  if (isOpen !== prevIsOpen) {
    setPrevIsOpen(isOpen);
    if (!isOpen) {
      setReason("");
    }
  }

  const hasReason = reason.trim().length > 0;
  const otherStores = (selectedStore?.owner_store_count ?? 1) - 1;

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className={cn("rounded-3xl border bg-background/95 shadow-sm backdrop-blur-sm", MOBILE_SHEET_DIALOG)}>
        <DialogHeader className="text-left">
          <DialogTitle className="font-serif text-2xl font-bold flex items-center gap-3">
            <Ban className="h-5 w-5 text-rose-500" aria-hidden />
            Suspend {selectedStore?.name}?
          </DialogTitle>
          <DialogDescription className="text-slate-600 dark:text-slate-400 pt-2">
            Locks the app for everyone at this store the next time each device connects. Their data stays, and you can undo this.
          </DialogDescription>
          {otherStores > 0 && (
            <p className="text-sm font-medium text-rose-700 dark:text-rose-300">
              {otherStores === 1
                ? `${selectedStore?.owner} can't sign in to their other store either.`
                : `${selectedStore?.owner} can't sign in to their ${otherStores} other stores either.`}
            </p>
          )}
        </DialogHeader>

        <div className="space-y-2 py-2">
          <Label htmlFor="suspension-reason" className="font-bold text-sm">Reason (the owner sees this)</Label>
          <Textarea
            id="suspension-reason"
            placeholder="e.g. Your store account has been suspended for violating our terms of usage. Please contact administrative support."
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            aria-invalid={!hasReason}
            className="min-h-[100px] rounded-xl border-slate-200 dark:border-slate-800 focus-visible:ring-rose-500"
          />
          {!hasReason && (
            <p className="text-xs font-medium text-rose-500">
              A reason is required - the store owner sees this text.
            </p>
          )}
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} className="h-11 rounded-xl font-bold">
            Cancel
          </Button>
          <Button
            onClick={() => handleSuspend(reason.trim())}
            className="h-11 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold"
            disabled={isPending || !hasReason}
          >
            {isPending ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
            Suspend
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface BillingHistoryDialogProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  selectedStore: AdminStoreSummary | null;
}

export function BillingHistoryDialog({
  isOpen,
  onOpenChange,
  selectedStore,
}: BillingHistoryDialogProps) {
  const { data, isLoading, isError } = useAdminStoreBillingHistory(
    isOpen ? (selectedStore?.id ?? null) : null,
  );

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="rounded-3xl border-slate-200 dark:border-slate-800 shadow-2xl max-w-2xl">
        <DialogHeader>
          <DialogTitle className="text-2xl font-black flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-indigo-500/10 flex items-center justify-center">
              <Receipt className="h-5 w-5 text-indigo-500" />
            </div>
            Billing History
          </DialogTitle>
          <DialogDescription className="text-slate-500 dark:text-slate-400 font-medium pt-2">
            Payment transactions for{" "}
            <span className="font-bold text-slate-900 dark:text-white">
              {selectedStore?.name}
            </span>
            .
          </DialogDescription>
        </DialogHeader>

        <div className="py-2 max-h-[60vh] overflow-y-auto">
          {isLoading && (
            <div className="flex items-center justify-center py-10">
              <Loader2 className="h-6 w-6 animate-spin text-indigo-500" />
            </div>
          )}

          {isError && (
            <p className="text-sm text-rose-500 font-medium py-6 text-center">
              Failed to load billing history. Please try again.
            </p>
          )}

          {!isLoading && !isError && data && data.transactions.length === 0 && (
            <p className="text-sm text-slate-500 dark:text-slate-400 font-medium py-6 text-center">
              No billing transactions found for this store.
            </p>
          )}

          {!isLoading && !isError && data && data.transactions.length > 0 && (
            <div className="space-y-2">
              {data.transactions.map((txn) => (
                <div
                  key={txn.id}
                  className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-800 p-4"
                >
                  <div>
                    <p className="font-bold text-slate-900 dark:text-slate-100">{txn.desc}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {formatDateSafe(txn.created_at, "dd/MM/yyyy HH:mm", txn.date)}
                      {txn.reference ? ` · Ref: ${txn.reference}` : ""}
                    </p>
                    <BillingRebateNote txn={txn} />
                  </div>
                  <div className="text-right">
                    <p className="font-black">{txn.amount}</p>
                    <p
                      className={`text-xs font-bold ${
                        txn.status.toLowerCase() === "success"
                          ? "text-emerald-500"
                          : txn.status.toLowerCase() === "failed"
                            ? "text-rose-500"
                            : "text-amber-500"
                      }`}
                    >
                      {txn.status}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <DialogFooter>
          <Button onClick={() => onOpenChange(false)} className="rounded-xl font-bold h-12 w-full">
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
