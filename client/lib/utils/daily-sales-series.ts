import { addDays, differenceInCalendarDays, format, startOfDay } from "date-fns";

export const DAILY_SERIES_MAX_DAYS = 92;

export interface DailySalesRow {
  day: string;
  total: number;
  transactions: number;
}

export interface DailySalesPoint extends DailySalesRow {
  label: string;
}

export function buildDailySeries(
  fromIso: string,
  toIso: string,
  rows: DailySalesRow[],
): DailySalesPoint[] | null {
  const start = startOfDay(new Date(fromIso));
  const end = startOfDay(new Date(toIso));
  const days = differenceInCalendarDays(end, start) + 1;
  if (!Number.isFinite(days) || days < 1 || days > DAILY_SERIES_MAX_DAYS) return null;

  const byDay = new Map(rows.map((row) => [row.day, row]));
  return Array.from({ length: days }, (_, i) => {
    const date = addDays(start, i);
    const day = format(date, "yyyy-MM-dd");
    const row = byDay.get(day);
    return {
      day,
      label: format(date, "dd/MM"),
      total: row?.total ?? 0,
      transactions: row?.transactions ?? 0,
    };
  });
}
