import { readJsonItem, writeJsonItem, type StorageKey } from "@/lib/storage-keys";

type Entry<T> = T & { userId: string };

function readEntries<T>(key: StorageKey): Entry<T>[] {
  const raw = readJsonItem<unknown>(key, []);
  return Array.isArray(raw) ? (raw as Entry<T>[]) : [];
}

export function readUserEntry<T>(key: StorageKey, userId: string): T | null {
  return readEntries<T>(key).find((entry) => entry?.userId === userId) ?? null;
}

export function writeUserEntry<T>(key: StorageKey, userId: string, value: T): void {
  const others = readEntries<T>(key).filter((entry) => entry?.userId !== userId);
  writeJsonItem(key, [...others, { ...value, userId }]);
}
