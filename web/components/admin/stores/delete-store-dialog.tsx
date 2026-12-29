import { useState } from "react";
import { Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useStorePurgePreview, type StorePurgePreview } from "@/lib/api/admin-hooks-store-lifecycle";
import { MOBILE_SHEET_DIALOG } from "@/lib/admin/mobile-sheet-dialog";
import { formatDateSafe } from "@/lib/utils/date-utils";
import { cn } from "@/lib/utils";
import type { AdminStoreSummary } from "@/lib/types/admin";

interface DeleteStoreDialogProps {
  store: AdminStoreSummary | null;
  onOpenChange: (open: boolean) => void;
  onConfirm: (confirmation: string) => void;
  onArchiveInstead: (store: AdminStoreSummary) => void;
  isPending: boolean;
}

const count = (n: number, one: string, many: string) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

export const storeNameMatches = (typed: string, name: string) =>
  typed.trim().toLowerCase() !== "" && typed.trim().toLowerCase() === name.trim().toLowerCase();

function salesLine(preview: StorePurgePreview) {
  const sales = preview.sales_count === 0 ? "No sales" : `${count(preview.sales_count, "sale", "sales")}, worth ${preview.sales_amount}`;
  return preview.voided_sales_count ? `${sales}, plus ${preview.voided_sales_count.toLocaleString("en-US")} voided` : sales;
}

function RemovalList({ preview, store }: { preview: StorePurgePreview; store: AdminStoreSummary }) {
  const otherStores = preview.owner_other_stores_count ?? (store.owner_store_count ?? 1) - 1;
  const signIns = count(preview.sign_ins_count, "sign-in", "sign-ins");
  return (
    <>
      <ul className="list-disc space-y-1 pl-5">
        <li>{salesLine(preview)}</li>
        <li>{`${count(preview.products_count, "product", "products")} and ${count(preview.customers_count, "customer", "customers")}`}</li>
        <li>{preview.online_store_removed ? `${signIns} and the online store` : signIns}</li>
        {preview.owner_deleted_too && <li>{`${store.owner}'s account and plan, because this is their only store`}</li>}
        <li>Every other record of this store, such as stock, suppliers and orders</li>
      </ul>
      {!preview.owner_deleted_too && otherStores > 0 && (
        <p>{`${store.owner} keeps their account and plan for their other ${otherStores === 1 ? "store" : "stores"}.`}</p>
      )}
      {preview.unsent_changes.map((device) => (
        <p key={device.device_id} className="rounded-2xl bg-amber-50 p-4 font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-300">
          {`${count(device.changes, "change", "changes")} on ${device.device_label ?? "Unnamed device"} ${device.changes === 1 ? "was" : "were"} never sent, as of its last report (${formatDateSafe(device.reported_at, "dd/MM/yyyy HH:mm", "unknown time")}). They will be lost too.`}
        </p>
      ))}
    </>
  );
}

export function DeleteStoreDialog({ store, onOpenChange, onConfirm, onArchiveInstead, isPending }: DeleteStoreDialogProps) {
  const [typed, setTyped] = useState("");
  const [prevStoreId, setPrevStoreId] = useState(store?.id ?? null);
  const { data: preview, isLoading, isError } = useStorePurgePreview(store?.id ?? null);

  if ((store?.id ?? null) !== prevStoreId) {
    setPrevStoreId(store?.id ?? null);
    setTyped("");
  }

  const name = store?.name ?? "";
  const blockedReason = preview?.blocked_reason ?? null;
  const canDelete = storeNameMatches(typed, name) && !isPending && blockedReason === null;

  return (
    <Dialog open={store !== null} onOpenChange={onOpenChange}>
      <DialogContent showCloseButton={false} className={cn("gap-5 rounded-3xl border bg-background/95 shadow-sm backdrop-blur-sm sm:max-w-xl", MOBILE_SHEET_DIALOG)}>
        <DialogClose asChild>
          <Button variant="ghost" size="icon" aria-label="Close" className="absolute top-4 right-4 h-11 w-11 rounded-xl bg-slate-100 dark:bg-slate-800">
            <X className="h-5 w-5" aria-hidden />
          </Button>
        </DialogClose>
        <DialogHeader className="pr-12 text-left">
          <DialogTitle className="font-serif text-2xl font-bold">Delete {name}?</DialogTitle>
          <DialogDescription className="text-slate-600 dark:text-slate-400">This removes, for good:</DialogDescription>
        </DialogHeader>

        <div className="space-y-3 text-slate-700 dark:text-slate-300">
          {isLoading && <p className="flex items-center gap-2 text-slate-500"><Loader2 className="h-4 w-4 animate-spin" aria-hidden />Counting what this removes…</p>}
          {isError && <p role="alert" className="text-rose-700 dark:text-rose-300">The counts could not be loaded. Deleting still removes everything this store holds.</p>}
          {preview && store && <RemovalList preview={preview} store={store} />}
          {blockedReason && <p role="alert" className="rounded-2xl bg-rose-50 p-4 font-medium text-rose-800 dark:bg-rose-950 dark:text-rose-300">{blockedReason}</p>}
        </div>

        <div className="space-y-2">
          <Label htmlFor="delete-store-confirmation" className="font-medium">Type {name} to confirm</Label>
          <Input
            id="delete-store-confirmation"
            autoComplete="off"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            className="h-12 rounded-xl"
          />
        </div>

        <DialogFooter className={cn("gap-2 max-sm:grid", store?.is_archived ? "max-sm:grid-cols-1" : "max-sm:grid-cols-2")}>
          {!store?.is_archived && (
            <Button variant="outline" className="h-11 rounded-xl font-bold" onClick={() => store && onArchiveInstead(store)}>
              Archive instead
            </Button>
          )}
          <Button className="h-11 rounded-xl bg-rose-600 font-bold text-white hover:bg-rose-700" disabled={!canDelete} onClick={() => onConfirm(typed)}>
            {isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" aria-hidden />}
            Delete for good
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
