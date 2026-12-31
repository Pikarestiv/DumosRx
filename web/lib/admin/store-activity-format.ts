import { differenceInCalendarDays, format, isValid, parseISO } from "date-fns";
import type { StoreActivityDay, StoreActivityEvent, StoreActivityPage } from "@/lib/types/admin-store-activity";

export function dayLabel(date: string, storeToday: string): string {
  const day = parseISO(date);
  const today = parseISO(storeToday);
  if (!isValid(day) || !isValid(today)) return date;
  const ago = differenceInCalendarDays(today, day);
  if (ago === 0) return "Today";
  if (ago === 1) return "Yesterday";
  return format(day, day.getFullYear() === today.getFullYear() ? "EEEE d MMMM" : "EEEE d MMMM yyyy");
}

export const timeRange = (event: StoreActivityEvent): string =>
  event.end_time ? `${event.start_time} to ${event.end_time}` : event.start_time;

export function mergeDays(pages: StoreActivityPage[]): StoreActivityDay[] {
  const days: StoreActivityDay[] = [];
  for (const day of pages.flatMap((page) => page.days)) {
    const last = days.at(-1);
    if (last?.date === day.date) last.events = [...last.events, ...day.events];
    else days.push({ date: day.date, events: [...day.events] });
  }
  return days;
}
