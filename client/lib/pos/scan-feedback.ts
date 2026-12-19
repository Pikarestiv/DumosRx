export type ScanFeedbackKind = "success" | "error";

const SUCCESS_TONE = { frequency: 1800, seconds: 0.09, type: "square" as OscillatorType };
const ERROR_TONES = [
  { frequency: 420, seconds: 0.12, type: "sine" as OscillatorType },
  { frequency: 300, seconds: 0.16, type: "sine" as OscillatorType },
];
const TONE_GAP_SECONDS = 0.03;
const SUCCESS_VIBRATION = 40;
const ERROR_VIBRATION = [60, 60, 60];

let sharedContext: AudioContext | null = null;

export function primeScanAudio(): void {
  try {
    if (!sharedContext) {
      const Ctor = globalThis.AudioContext;
      if (typeof Ctor !== "function") return;
      sharedContext = new Ctor();
    }
    if (sharedContext.state === "suspended") void sharedContext.resume().catch(() => {});
  } catch {
    sharedContext = null;
  }
}

function playTone(ctx: AudioContext, tone: (typeof ERROR_TONES)[number], startAt: number): number {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = tone.type;
  osc.frequency.setValueAtTime(tone.frequency, startAt);
  gain.gain.setValueAtTime(0.15, startAt);
  gain.gain.exponentialRampToValueAtTime(0.001, startAt + tone.seconds);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(startAt);
  osc.stop(startAt + tone.seconds);
  return startAt + tone.seconds;
}

function vibrate(kind: ScanFeedbackKind): void {
  if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") return;
  try {
    navigator.vibrate(kind === "success" ? SUCCESS_VIBRATION : ERROR_VIBRATION);
  } catch {}
}

export function playScanFeedback(kind: ScanFeedbackKind, { sound }: { sound: boolean }): void {
  vibrate(kind);
  const ctx = sharedContext;
  if (!sound || !ctx) return;
  try {
    let at = ctx.currentTime;
    const tones = kind === "success" ? [SUCCESS_TONE] : ERROR_TONES;
    for (const tone of tones) at = playTone(ctx, tone, at) + TONE_GAP_SECONDS;
  } catch {}
}
