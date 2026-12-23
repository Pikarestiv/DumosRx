import { apiClient } from "@/lib/api/client";
import type { UnitEntry } from "@/lib/db/queries/inventory-units-register";
import { normaliseImei, normaliseSerial } from "./identifier-normalise";

export interface ElsewhereMatch {
  index: number;
  storeName: string;
}

// Online only, 2 s per number: a live match at another branch blocks registration ("Transfer it instead"). Offline or slow, it is skipped.
export async function findAtOtherBranches(entries: UnitEntry[]): Promise<{ matches: ElsewhereMatch[]; skipped: boolean }> {
  if (!navigator.onLine) return { matches: [], skipped: true };
  let skipped = false;
  const results = await Promise.all(entries.map(async (entry, index) => {
    const value = normaliseImei(entry.imei_1) ?? normaliseSerial(entry.serial_number);
    if (!value) return null;
    try {
      const { units } = await apiClient.lookupUnitAtOtherBranches(value);
      return units[0] ? { index, storeName: units[0].store_name ?? "another branch" } : null;
    } catch {
      skipped = true;
      return null;
    }
  }));
  return { matches: results.filter((r): r is ElsewhereMatch => r !== null), skipped };
}
