import { useNotificationChime } from "@/lib/store/use-notification-chime";

export const NOTIFICATION_CHIME_CATEGORIES = ["online_order", "notification"] as const;
export type NotificationChimeCategory = (typeof NOTIFICATION_CHIME_CATEGORIES)[number];

type AudioContextCtor = typeof AudioContext;

function audioContextCtor(): AudioContextCtor | undefined {
  if (typeof window === "undefined") return undefined;
  const ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioContextCtor }).webkitAudioContext;
  return typeof ctor === "function" ? ctor : undefined;
}

export function playNotificationChime(_category: NotificationChimeCategory): boolean {
  if (!useNotificationChime.getState().chimeEnabled) return false;
  try {
    const Ctor = audioContextCtor();
    if (!Ctor) return false;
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
    void Promise.resolve(ctx.resume()).catch(() => undefined);
    setTimeout(() => void Promise.resolve(ctx.close()).catch(() => undefined), 1500);
    return true;
  } catch {
    return false;
  }
}
