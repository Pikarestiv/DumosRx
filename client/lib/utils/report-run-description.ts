import type { DateRangeValue } from "@/components/ui/date-range-picker";
import { formatDateSafe, formatDateToDDMMYYYY, parseLocalDateOnly } from "@/lib/utils/date-utils";

export interface ReportFreshness {
  text: string;
  tone: "info" | "warning";
}

export function describeReportFreshness({
  lastSyncAt,
  pendingCount,
}: {
  lastSyncAt: string | null;
  pendingCount: number;
}): ReportFreshness {
  const syncedAt = formatDateSafe(lastSyncAt, "dd/MM/yyyy HH:mm", "");
  if (!syncedAt) {
    return {
      text: "This device hasn't synced yet, so the report only shows what was recorded on it.",
      tone: "warning",
    };
  }
  const base = `Data as of the ${syncedAt} sync.`;
  if (pendingCount <= 0) return { text: base, tone: "info" };
  const waiting =
    pendingCount === 1
      ? "Includes 1 change from this device that hasn't synced yet."
      : `Includes ${pendingCount} changes from this device that haven't synced yet.`;
  return { text: `${base} ${waiting}`, tone: "warning" };
}

function describePeriod(range: DateRangeValue): string {
  if (!range.from && !range.to) return "All time";
  const from = range.from ? formatDateToDDMMYYYY(parseLocalDateOnly(range.from)) : "";
  const to = range.to ? formatDateToDDMMYYYY(parseLocalDateOnly(range.to)) : "";
  if (from && to && from === to) return from;
  return `${from || "Start"} – ${to || "Today"}`;
}

export function describeReportRun({
  generatedAt,
  storeName,
  dateRange,
  staffName,
  paymentLabel,
  takesDateRange,
  takesSalesFilters,
}: {
  generatedAt: Date;
  storeName: string;
  dateRange: DateRangeValue;
  staffName?: string;
  paymentLabel?: string;
  takesDateRange: boolean;
  takesSalesFilters: boolean;
}): string {
  const parts = [`Generated ${formatDateSafe(generatedAt, "dd/MM/yyyy HH:mm")}`];
  parts.push(takesDateRange ? describePeriod(dateRange) : "As at generation");
  if (takesSalesFilters) {
    parts.push(staffName ?? "All staff", paymentLabel ?? "All methods");
  }
  parts.push(storeName);
  return parts.join(" · ");
}
