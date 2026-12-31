import { Fragment, useState } from "react";
import { MoreVertical, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { MOBILE_SHEET_DIALOG } from "@/lib/admin/mobile-sheet-dialog";
import { cn } from "@/lib/utils";
import { useStoreMenuItems, type StoreMenuSurface, type StoreRowActionHandlers } from "@/hooks/use-store-menu-items";
import type { AdminStoreSummary } from "@/lib/types/admin";
import type { AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { MENU_ITEM_TONE, MenuItemContent } from "./store-row-actions";

interface StoreRowSheetProps extends StoreRowActionHandlers {
  store: AdminStoreSummary;
  pendingStoreId: string | null;
  router: AppRouterInstance;
  surface?: StoreMenuSurface;
}

const ROW = "flex min-h-14 w-full items-center gap-4 rounded-xl px-2 text-left text-lg font-medium hover:bg-slate-100 disabled:opacity-60 dark:hover:bg-slate-800";

export function StoreRowSheet({ store, pendingStoreId, router, surface = "list", ...handlers }: StoreRowSheetProps) {
  const [open, setOpen] = useState(false);
  const groups = useStoreMenuItems(store, surface, handlers, pendingStoreId, router);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          variant={surface === "detail" ? "outline" : "ghost"}
          size="icon"
          aria-label={`Actions for ${store.name}`}
          className={cn("h-11 w-11", surface === "detail" ? "rounded-xl dark:border-slate-800 dark:bg-slate-900" : "hover:bg-indigo-50 dark:hover:bg-indigo-500/10")}
        >
          <MoreVertical className={cn("h-4 w-4", surface === "detail" ? "text-slate-700 dark:text-slate-300" : "text-slate-400")} />
        </Button>
      </DialogTrigger>
      <DialogContent showCloseButton={false} className={cn("gap-3 rounded-3xl border bg-background/95 shadow-sm backdrop-blur-sm", MOBILE_SHEET_DIALOG)}>
        <div className="flex items-center justify-between gap-3">
          <DialogTitle className="font-serif text-2xl font-bold">{store.name}</DialogTitle>
          <DialogClose asChild>
            <Button variant="ghost" size="icon" aria-label="Close" className="h-11 w-11 rounded-xl bg-slate-100 dark:bg-slate-800">
              <X className="h-5 w-5" aria-hidden />
            </Button>
          </DialogClose>
        </div>
        <DialogDescription className="sr-only">Actions for {store.name}</DialogDescription>
        <nav aria-label={`Actions for ${store.name}`}>
          {groups.map((group, index) => (
            <Fragment key={group[0].key}>
              {index > 0 && <hr className="my-2 border-slate-200 dark:border-slate-800" />}
              {group.map((item) =>
                item.href ? (
                  <a key={item.key} href={item.href} target="_blank" rel="noopener noreferrer" className={cn(ROW, MENU_ITEM_TONE(item))} onClick={() => setOpen(false)}>
                    <MenuItemContent item={item} />
                  </a>
                ) : (
                  <button
                    key={item.key}
                    type="button"
                    disabled={item.busy}
                    className={cn(ROW, MENU_ITEM_TONE(item))}
                    onClick={() => {
                      setOpen(false);
                      item.onSelect?.();
                    }}
                  >
                    <MenuItemContent item={item} />
                  </button>
                ),
              )}
            </Fragment>
          ))}
        </nav>
      </DialogContent>
    </Dialog>
  );
}
