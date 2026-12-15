"use client";

import { ChevronDown, Download, FileDown, FileText, Loader2, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { ReportAction } from "@/lib/hooks/use-report-center";

const OPTIONS: { action: ReportAction; label: string; hint: string; icon: typeof Printer }[] = [
  { action: "print", label: "Print", hint: "Receipt printer or A4", icon: Printer },
  { action: "pdf", label: "Download PDF", hint: "Laid out for reading and filing", icon: FileDown },
  { action: "csv", label: "Download CSV", hint: "Plain rows for your accountant or a spreadsheet", icon: FileText },
];

interface ReportExportMenuProps {
  isExporting: boolean;
  onExport: (action: ReportAction) => void;
}

export function ReportExportMenu({ isExporting, onExport }: ReportExportMenuProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" className="gap-1.5 shrink-0" disabled={isExporting}>
          {isExporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
          <span className="hidden sm:inline">Print / Export</span>
          <span className="sm:hidden">Export</span>
          <ChevronDown className="h-3.5 w-3.5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        {OPTIONS.map(({ action, label, hint, icon: Icon }) => (
          <DropdownMenuItem
            key={action}
            onClick={() => onExport(action)}
            className="cursor-pointer items-start gap-2.5 py-2"
          >
            <Icon className="h-4 w-4 mt-0.5 text-inherit" />
            <span className="flex flex-col">
              <span className="text-[13px] font-medium">{label}</span>
              <span className="text-[11.5px] text-muted-foreground">{hint}</span>
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
