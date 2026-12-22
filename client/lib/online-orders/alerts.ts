import type { OnlineOrder } from "@/lib/types/online-order";

const FRESH_MS = 10 * 60 * 1000;
const MAX_SEEN = 500;

const seenKey = (storeId: string) => `dumosrx.seenOnlineOrderIds.${storeId}`;

function readSeen(storeId: string): string[] | null {
  try {
    const raw = localStorage.getItem(seenKey(storeId));
    const parsed = raw ? JSON.parse(raw) : null;
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : null;
  } catch {
    return null;
  }
}

// Each till alerts once per order. The first run seeds silently, except orders still under 10 minutes old.
export function takeNewOrders(storeId: string, pending: OnlineOrder[], now = Date.now()): OnlineOrder[] {
  const seen = readSeen(storeId);
  const firstRun = seen === null;
  const known = new Set(seen ?? []);
  const fresh = pending.filter((o) => {
    if (known.has(o.id)) return false;
    if (!firstRun) return true;
    const placed = Date.parse(o.created_at);
    return Number.isFinite(placed) && now - placed < FRESH_MS;
  });
  const next = [...(seen ?? []), ...pending.map((o) => o.id).filter((id) => !known.has(id))].slice(-MAX_SEEN);
  try {
    localStorage.setItem(seenKey(storeId), JSON.stringify(next));
  } catch {
    return fresh;
  }
  return fresh;
}

export function describeNewOrders(orders: OnlineOrder[]): string {
  if (orders.length === 1) {
    const [order] = orders;
    return `New online order from ${order.customer_name || "a customer"}`;
  }
  return `${orders.length} new online orders`;
}

type AudioContextCtor = typeof AudioContext;

// Never loops; a play() refused by autoplay policy is swallowed (the toast and badges still show).
export function playOnlineOrderChime(): void {
  try {
    const Ctor = (window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioContextCtor }).webkitAudioContext) as AudioContextCtor | undefined;
    if (!Ctor) return;
    const ctx = new Ctor();
    const gain = ctx.createGain();
    gain.connect(ctx.destination);
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.9);
    [880, 1318.5].forEach((frequency, i) => {
      const tone = ctx.createOscillator();
      tone.frequency.value = frequency;
      tone.connect(gain);
      tone.start(ctx.currentTime + i * 0.18);
      tone.stop(ctx.currentTime + 0.9);
    });
    void ctx.resume().catch(() => undefined);
    setTimeout(() => void ctx.close().catch(() => undefined), 1500);
  } catch {
    return;
  }
}
