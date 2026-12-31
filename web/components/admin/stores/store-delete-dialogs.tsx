import { Loader2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { MOBILE_SHEET_DIALOG } from "@/lib/admin/mobile-sheet-dialog";
import { cn } from "@/lib/utils";
import type { AdminStoreSummary } from "@/lib/types/admin";

interface ArchiveStoreDialogProps {
  store: AdminStoreSummary | null;
  onOpenChange: (open: boolean) => void;
  onConfirm: (reason: string) => void;
  isPending: boolean;
}

export function ArchiveStoreDialog({
  store,
  onOpenChange,
  onConfirm,
  isPending,
}: ArchiveStoreDialogProps) {
  const [reason, setReason] = useState("");
  const [prevStoreId, setPrevStoreId] = useState(store?.id ?? null);

  if ((store?.id ?? null) !== prevStoreId) {
    setPrevStoreId(store?.id ?? null);
    setReason("");
  }

  return (
    <Dialog open={store !== null} onOpenChange={onOpenChange}>
      <DialogContent className={cn("rounded-3xl border bg-background/95 shadow-sm backdrop-blur-sm", MOBILE_SHEET_DIALOG)}>
        <DialogHeader className="text-left">
          <DialogTitle className="font-serif text-2xl font-bold">Archive {store?.name}?</DialogTitle>
          <DialogDescription className="text-slate-600 dark:text-slate-400 pt-2">
            Hides the store and signs everyone out. It can&apos;t sync until you bring it back. Their plan isn&apos;t changed.
            {(store?.owner_store_count ?? 0) > 1 && ` ${store?.owner} is signed out of their other stores too, and can sign back in.`}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2 py-4">
          <Label htmlFor="archive-reason" className="font-bold text-sm">
            Reason (internal note, optional)
          </Label>
          <Textarea
            id="archive-reason"
            placeholder="e.g. Duplicate of the Ikeja branch account."
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="min-h-[80px] rounded-xl border-slate-200 dark:border-slate-800"
          />
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" className="h-11 font-bold rounded-xl" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            className="h-11 font-bold rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900"
            disabled={isPending}
            onClick={() => onConfirm(reason.trim())}
          >
            {isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            Archive
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
