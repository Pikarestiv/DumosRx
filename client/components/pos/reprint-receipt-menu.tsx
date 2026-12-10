"use client";

import { ChevronDown, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

interface ReprintReceiptMenuProps {
  altPaperLabel: string;
  onPrint: (docType: "receipt" | "tax", altPaper: boolean) => void;
}

export function ReprintReceiptMenu({ altPaperLabel, onPrint }: ReprintReceiptMenuProps) {
  return (
    <DropdownMenu>
      <div className="flex w-full sm:w-auto">
        <Button onClick={() => onPrint("receipt", false)} className="flex-1 sm:w-auto rounded-r-none">
          <Printer className="w-4 h-4 mr-2" />
          Print Receipt
        </Button>
        <DropdownMenuTrigger asChild>
          <Button
            aria-label="More print options"
            className="rounded-l-none border-l border-primary-foreground/20 px-2"
          >
            <ChevronDown className="w-4 h-4" aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
      </div>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={() => onPrint("tax", false)}>Print Tax Invoice</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => onPrint("receipt", true)}>
          Print Receipt ({altPaperLabel})
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => onPrint("tax", true)}>
          Print Tax Invoice ({altPaperLabel})
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
