import { STORAGE_KEYS } from "@/lib/storage-keys";
import { readUserEntry, writeUserEntry } from "@/lib/utils/per-user-storage";

export interface DailyTipState {
  day: string;
  offset: number;
  hiddenDay: string | null;
}

function dayNumber(localDate: string): number {
  const [y, m, d] = localDate.split("-").map(Number);
  return Math.floor(Date.UTC(y, (m || 1) - 1, d || 1) / 86_400_000);
}

function userSeed(userId: string): number {
  let hash = 0;
  for (const ch of userId) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return hash;
}

export function dailyTipIndex(count: number, userId: string, localDate: string, offset: number): number {
  if (count <= 0) return -1;
  const raw = dayNumber(localDate) + userSeed(userId) + offset;
  return ((raw % count) + count) % count;
}

export function readDailyTipState(userId: string, today: string): DailyTipState {
  const stored = readUserEntry<DailyTipState>(STORAGE_KEYS.dashboardTip, userId);
  const hiddenDay = stored?.hiddenDay === today ? today : null;
  if (!stored || stored.day !== today) return { day: today, offset: 0, hiddenDay };
  return { day: today, offset: Number(stored.offset) || 0, hiddenDay };
}

export function writeDailyTipState(userId: string, state: DailyTipState): void {
  writeUserEntry(STORAGE_KEYS.dashboardTip, userId, state);
}
