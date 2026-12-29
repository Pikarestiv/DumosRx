"use client";

import { RefObject } from "react";
import { TableExportMenu } from "../table-export-menu";
import { DAY_CLOSES_HEADERS, dayClosesPdfRows, dayClosesRows } from "@/lib/utils/day-closes-export";
import type { DayCloseSummary } from "@/lib/db/queries/day-close-summaries";
import { METHOD_TOTALS_NOTE } from "@/lib/utils/daily-close-breakdown";
import { dayLabel } from "./day-close-rows";

interface DayClosesActionsProps {
  days: DayCloseSummary[];
  printRef: RefObject<HTMLDivElement | null>;
  storeName: string;
  currencyCode?: string;
}

export function DayClosesActions({ days, printRef, storeName, currencyCode }: DayClosesActionsProps) {
  const dates = days.map((d) => d.day).sort();
  return (
    <TableExportMenu
      title="Daily close"
      storeName={storeName}
      subtitle={`${dayLabel(dates[0])} to ${dayLabel(dates[dates.length - 1])}. ${METHOD_TOTALS_NOTE}`}
      filename={`DailyClose_${dates[0]}_to_${dates[dates.length - 1]}`}
      headers={DAY_CLOSES_HEADERS}
      pdfRows={dayClosesPdfRows(days, currencyCode)}
      csvRows={dayClosesRows(days, (value) => value)}
      printRef={printRef}
    />
  );
}
