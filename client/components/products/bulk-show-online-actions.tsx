"use client";

import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Globe } from "lucide-react";

import {
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useBulkShowOnlineMutation } from "@/lib/hooks/use-bulk-show-online-mutation";
import { useOnlineListingCap } from "@/lib/hooks/use-online-listing-cap";
import { previewBulkListing } from "@/lib/db/queries/product-visibility";
import { listingCapState, overCapMessage, type ListingCapState } from "@/lib/utils/storefront-entitlements";
import {
  bulkListDescription,
  bulkListResultText,
  bulkListTitle,
  bulkRemoveResultText,
  bulkRemoveTitle,
  type BulkListingPreview,
} from "@/lib/utils/bulk-online-listing";

interface PendingBulkListing {
  showOnline: boolean;
  preview: BulkListingPreview;
  cap: ListingCapState;
}

export function useBulkShowOnlineActions({
  onUpdated,
}: {
  onUpdated: () => void;
}): {
  menuItems: ReactNode;
  renderSheetItems: (onAction: () => void) => ReactNode;
  overlays: ReactNode;
} {
  const [pending, setPending] = useState<PendingBulkListing | null>(null);
  const mutation = useBulkShowOnlineMutation();
  const listingCap = useOnlineListingCap();

  const start = async (showOnline: boolean) => {
    const preview = await previewBulkListing();
    const cap = listingCap.applies ? { ...listingCapState(listingCap.cap, true, preview.listed), tier: listingCap.tier } : listingCap;
    if (!showOnline && preview.listed === 0) {
      toast.info("No products are listed on your online store");
      return;
    }
    if (showOnline && preview.toList === 0) {
      toast.info(
        preview.controlled > 0
          ? "Every product that can be sold online is already listed. Controlled substances can't be sold online."
          : "Every product is already listed on your online store",
      );
      return;
    }
    if (showOnline && cap.applies && cap.remaining === 0) {
      toast.error(overCapMessage(cap.cap ?? 0, cap.tier));
      return;
    }
    setPending({ showOnline, preview, cap });
  };

  const handleConfirm = () => {
    if (!pending) return;
    const { showOnline, cap } = pending;
    setPending(null);
    const maxToList = showOnline && cap.applies ? (cap.remaining ?? 0) : undefined;

    mutation.mutate(
      { showOnline, maxToList },
      {
        onSuccess: (result) => {
          toast.success(showOnline ? bulkListResultText(result, cap) : bulkRemoveResultText(result.changed));
          onUpdated();
        },
        onError: (error) => {
          console.error(error);
          toast.error(error instanceof Error ? error.message : "Couldn't update those products");
        },
      },
    );
  };

  const menuItems = (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger disabled={mutation.isPending}>
        <Globe className="h-3.5 w-3.5" />
        Online store visibility
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent>
        <DropdownMenuItem onSelect={() => void start(true)}>List all products on online store</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void start(false)}>Remove all products from online store</DropdownMenuItem>
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );

  const renderSheetItems = (onAction: () => void) => (
    <div className="rounded-xl px-3 py-2.5 space-y-1.5">
      <div className="flex items-center gap-3 text-sm font-medium text-foreground">
        <Globe className="h-4 w-4 text-muted-foreground shrink-0" />
        <span>Online store visibility</span>
      </div>
      <div className="pl-7 flex flex-col gap-1">
        <button
          type="button"
          disabled={mutation.isPending}
          onClick={() => {
            onAction();
            void start(true);
          }}
          className="w-full rounded-lg px-2.5 py-2 text-left text-xs font-medium text-foreground hover:bg-muted/60 transition-colors disabled:opacity-50"
        >
          List all products on online store
        </button>
        <button
          type="button"
          disabled={mutation.isPending}
          onClick={() => {
            onAction();
            void start(false);
          }}
          className="w-full rounded-lg px-2.5 py-2 text-left text-xs font-medium text-foreground hover:bg-muted/60 transition-colors disabled:opacity-50"
        >
          Remove all products from online store
        </button>
      </div>
    </div>
  );

  const overlays = (
    <AlertDialog open={pending !== null} onOpenChange={(open) => !open && setPending(null)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {pending && (pending.showOnline ? bulkListTitle(pending.preview) : bulkRemoveTitle(pending.preview))}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {pending &&
              (pending.showOnline
                ? bulkListDescription(pending.preview, pending.cap)
                : "They stay in your inventory and on the till. Your storefront page updates at its next refresh, which can take a while.")}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={handleConfirm}>{pending?.showOnline ? "List all" : "Remove all"}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  return { menuItems, renderSheetItems, overlays };
}
