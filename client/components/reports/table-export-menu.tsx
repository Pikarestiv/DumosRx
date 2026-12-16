"use client";

import { RefObject, useState } from "react";
import { toast } from "sonner";
import { ReportExportMenu } from "./report-export-menu";
import { printNode } from "@/lib/utils/print-node";
import { downloadBlob } from "@/lib/utils/download-blob";
import { generateReportPdfBlob } from "@/lib/utils/report-pdf";
import { rowsToCsv, type ExportCell } from "@/lib/utils/table-export";
import type { ReportAction } from "@/lib/hooks/use-report-center";

interface TableExportMenuProps {
  title: string;
  storeName: string;
  subtitle?: string;
  filename: string;
  headers: string[];
  pdfRows: Record<string, ExportCell>[];
  csvRows?: Record<string, ExportCell>[];
  printRef: RefObject<HTMLElement | null>;
}

export function TableExportMenu({ title, storeName, subtitle, filename, headers, pdfRows, csvRows = pdfRows, printRef }: TableExportMenuProps) {
  const [isExporting, setIsExporting] = useState(false);

  const run = async (action: ReportAction) => {
    setIsExporting(true);
    try {
      if (action === "print" && printRef.current) await printNode(printRef.current as HTMLDivElement);
      else if (action === "csv") downloadBlob(new Blob([rowsToCsv(headers, csvRows)], { type: "text/csv;charset=utf-8;" }), `${filename}.csv`);
      else if (action === "pdf") downloadBlob(await generateReportPdfBlob({ storeName, title, subtitle, headers, rows: pdfRows }), `${filename}.pdf`);
    } catch (err) {
      console.error(`[export] Failed to export ${title}:`, err);
      toast.error("Couldn't export this. Please try again.");
    } finally {
      setIsExporting(false);
    }
  };

  return <ReportExportMenu isExporting={isExporting} onExport={(action) => void run(action)} />;
}
