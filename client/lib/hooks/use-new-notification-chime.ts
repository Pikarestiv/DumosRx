import { useEffect } from "react";
import { playNotificationChime } from "@/lib/notifications/chime";

const MAX_SEEN = 500;
const seenKey = (storeId: string) => `dumosrx.chimedNotificationIds.${storeId}`;

function readSeen(storeId: string): string[] | null {
  try {
    const parsed = JSON.parse(localStorage.getItem(seenKey(storeId)) ?? "null");
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : null;
  } catch {
    return null;
  }
}

export function useNewNotificationChime({ ids, ready, storeId }: { ids: string[]; ready: boolean; storeId: string | null }): void {
  const signature = ids.join("\n");
  useEffect(() => {
    if (!ready || !storeId) return;
    const current = signature ? signature.split("\n") : [];
    const seen = readSeen(storeId);
    const known = new Set(seen ?? []);
    const fresh = current.filter((id) => !known.has(id));
    if (seen !== null && fresh.length === 0) return;
    try {
      localStorage.setItem(seenKey(storeId), JSON.stringify([...(seen ?? []), ...fresh].slice(-MAX_SEEN)));
    } catch {
      return;
    }
    if (seen !== null) playNotificationChime("notification");
  }, [signature, ready, storeId]);
}
