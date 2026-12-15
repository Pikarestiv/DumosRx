"use client";

import { RefObject, useState } from "react";
import { toast } from "sonner";
import { ReportExportMenu } from "../report-export-menu";
import { printNode } from "@/lib/utils/print-node";
import { downloadBlob } from "@/lib/utils/download-blob";
import { generateReportPdfBlob } from "@/lib/utils/report-pdf";
import { DAY_CLOSES_HEADERS, dayClosesCsv, dayClosesPdfRows } from "@/lib/utils/day-closes-export";
import type { ReportAction } from "@/lib/hooks/use-report-center";
import type { DayCloseSummary } from "@/lib/db/queries/day-close-summaries";

interface DayClosesActionsProps {
  days: DayCloseSummary[];
  printRef: RefObject<HTMLDivElement | null>;
  storeName: string;
  currencyCode?: string;
}

export function DayClosesActions({ days, printRef, storeName, currencyCode }: DayClosesActionsProps) {
  const [isExporting, setIsExporting] = useState(false);
  const dates = days.map((d) => d.day).sort();
  const from = dates[0];
  const to = dates[dates.length - 1];
  const filename = `DailyClose_${from}_to_${to}`;

  const run = async (action: ReportAction) => {
    setIsExporting(true);
    try {
      if (action === "print" && printRef.current) await printNode(printRef.current);
      else if (action === "csv") downloadBlob(new Blob([dayClosesCsv(days)], { type: "text/csv;charset=utf-8;" }), `${filename}.csv`);
      else if (action === "pdf") {
        const blob = await generateReportPdfBlob({
          storeName,
          title: "Daily close",
          subtitle: `${from} to ${to}`,
          headers: DAY_CLOSES_HEADERS,
          rows: dayClosesPdfRows(days, currencyCode),
        });
        downloadBlob(blob, `${filename}.pdf`);
      }
    } catch (err) {
      console.error("[daily-close] Failed to export the day list:", err);
      toast.error("Couldn't export the days. Please try again.");
    } finally {
      setIsExporting(false);
    }
  };

  return <ReportExportMenu isExporting={isExporting} onExport={(action) => void run(action)} />;
}
