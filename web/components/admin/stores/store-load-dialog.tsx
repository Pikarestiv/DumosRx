import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { MOBILE_SHEET_DIALOG } from "@/lib/admin/mobile-sheet-dialog";
import { cn } from "@/lib/utils";

interface StoreLoadDialogProps {
  open: boolean;
  title: string;
  isError: boolean;
  onRetry: () => void;
  onOpenChange: (open: boolean) => void;
}

export function StoreLoadDialog({ open, title, isError, onRetry, onOpenChange }: StoreLoadDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={cn("gap-4 rounded-3xl border bg-background/95 shadow-sm backdrop-blur-sm sm:max-w-md", MOBILE_SHEET_DIALOG)}>
        <DialogHeader className="text-left">
          <DialogTitle className="text-2xl font-bold">{title}</DialogTitle>
          <DialogDescription>{isError ? "The store could not be loaded." : "Loading the store…"}</DialogDescription>
        </DialogHeader>
        {isError ? (
          <Button variant="outline" className="h-11 w-full sm:w-auto" onClick={onRetry}>Retry</Button>
        ) : (
          <div role="status" className="flex justify-center py-6">
            <Loader2 className="h-8 w-8 animate-spin text-indigo-500" aria-hidden />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
