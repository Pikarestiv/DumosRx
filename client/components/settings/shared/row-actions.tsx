"use client";

import { MoreHorizontal, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { HintTooltip } from "@/components/ui/hint-tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export interface RowMenuItem {
  label: string;
  onSelect: () => void;
  destructive?: boolean;
}

export function RowActions({ name, onEdit, menu = [] }: { name: string; onEdit?: () => void; menu?: RowMenuItem[] }) {
  return (
    <div className="flex shrink-0 items-center gap-1">
      {onEdit && (
        <HintTooltip text={`Edit ${name}`}>
          <Button variant="ghost" size="icon" aria-label={`Edit ${name}`} onClick={onEdit}>
            <Pencil className="h-4 w-4" />
          </Button>
        </HintTooltip>
      )}
      {menu.length > 0 && (
        <DropdownMenu>
          <HintTooltip text={`More actions for ${name}`}>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label={`More actions for ${name}`}>
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
          </HintTooltip>
          <DropdownMenuContent align="end">
            {menu.map((item) => (
              <DropdownMenuItem
                key={item.label}
                onSelect={item.onSelect}
                className={item.destructive ? "text-destructive focus:text-destructive" : undefined}
              >
                {item.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}
