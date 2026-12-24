import { Fragment } from "react";
import { MoreVertical, ChevronDown, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ADMIN_ROW_MENU_PLACEMENT } from "@/lib/admin/row-menu-placement";
import { cn } from "@/lib/utils";
import {
  useStoreMenuItems,
  type StoreMenuItem,
  type StoreMenuSurface,
  type StoreRowActionHandlers,
} from "@/hooks/use-store-menu-items";
import type { AdminStoreSummary } from "@/lib/types/admin";
import type { AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";

export type { StoreRowActionHandlers };

interface StoreRowActionsProps extends StoreRowActionHandlers {
  store: AdminStoreSummary;
  pendingStoreId: string | null;
  router: AppRouterInstance;
  surface?: StoreMenuSurface;
}

export const MENU_ITEM_TONE = (item: StoreMenuItem) =>
  item.danger ? "text-rose-600 dark:text-rose-400" : "text-slate-900 dark:text-slate-100";

export function MenuItemContent({ item }: { item: StoreMenuItem }) {
  const Icon = item.busy ? Loader2 : item.icon;
  return (
    <>
      <Icon className={cn("h-4 w-4 shrink-0", item.busy && "animate-spin", !item.danger && "text-slate-500 dark:text-slate-400")} aria-hidden />
      {item.label}
    </>
  );
}

export function StoreRowActions({ store, pendingStoreId, router, surface = "list", ...handlers }: StoreRowActionsProps) {
  const groups = useStoreMenuItems(store, surface, handlers, pendingStoreId, router);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {surface === "detail" ? (
          <Button
            variant="outline"
            aria-label={`Actions for ${store.name}`}
            className="border-2 font-bold dark:bg-slate-900 dark:border-slate-800"
          >
            Actions
            <ChevronDown className="h-4 w-4 ml-2 text-slate-400" />
          </Button>
        ) : (
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Actions for ${store.name}`}
            className="hover:bg-indigo-50 dark:hover:bg-indigo-500/10"
          >
            <MoreVertical className="h-4 w-4 text-slate-400" />
          </Button>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        {...ADMIN_ROW_MENU_PLACEMENT}
        className="w-60 p-2 rounded-2xl border-slate-200 dark:border-slate-800 bg-background/95 backdrop-blur-sm shadow-sm"
      >
        {groups.map((group, index) => (
          <Fragment key={group[0].key}>
            {index > 0 && <DropdownMenuSeparator className="my-1 bg-slate-100 dark:bg-slate-800" />}
            {group.map((item) => (
              <DropdownMenuItem
                key={item.key}
                asChild={Boolean(item.href)}
                disabled={item.busy}
                onSelect={item.onSelect}
                className={cn("min-h-11 cursor-pointer gap-3 rounded-xl px-3 font-medium", MENU_ITEM_TONE(item))}
              >
                {item.href ? (
                  <a href={item.href} target="_blank" rel="noopener noreferrer">
                    <MenuItemContent item={item} />
                  </a>
                ) : (
                  <MenuItemContent item={item} />
                )}
              </DropdownMenuItem>
            ))}
          </Fragment>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
