import { Fragment } from "react";
import { MoreVertical } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { MENU_ITEM_TONE, MenuItemContent } from "@/components/admin/stores/store-row-actions";
import { useUserMenuItems, type OpenUserDialog } from "@/hooks/use-user-menu-items";
import { ADMIN_ROW_MENU_PLACEMENT } from "@/lib/admin/row-menu-placement";
import { cn } from "@/lib/utils";
import type { AdminUser } from "@/lib/types/admin";

interface UserRowMenuProps {
  user: AdminUser;
  onOpen: () => void;
  onDialog: OpenUserDialog;
}

export function UserRowMenu({ user, onOpen, onDialog }: UserRowMenuProps) {
  const groups = useUserMenuItems(user, onOpen, onDialog);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={`Actions for ${user.name}`} className="h-11 w-11 hover:bg-indigo-50 dark:hover:bg-indigo-500/10">
          <MoreVertical className="h-4 w-4 text-slate-400" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        {...ADMIN_ROW_MENU_PLACEMENT}
        className="w-60 rounded-2xl border-slate-200 bg-background/95 p-2 shadow-sm backdrop-blur-sm dark:border-slate-800"
      >
        {groups.map((group, index) => (
          <Fragment key={group[0].key}>
            {index > 0 && <DropdownMenuSeparator className="my-1 bg-slate-100 dark:bg-slate-800" />}
            {group.map((entry) => (
              <DropdownMenuItem
                key={entry.key}
                asChild={Boolean(entry.href)}
                onSelect={entry.onSelect}
                className={cn("min-h-11 cursor-pointer gap-3 rounded-xl px-3 font-medium", MENU_ITEM_TONE(entry))}
              >
                {entry.href ? (
                  <a href={entry.href} target="_blank" rel="noopener noreferrer">
                    <MenuItemContent item={entry} />
                  </a>
                ) : (
                  <MenuItemContent item={entry} />
                )}
              </DropdownMenuItem>
            ))}
          </Fragment>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
