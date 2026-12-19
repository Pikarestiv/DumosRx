export const CAMERA_DUPLICATE_WINDOW_MS = 1000;

export function createCameraDedupe(windowMs = CAMERA_DUPLICATE_WINDOW_MS) {
  const lastSeen = new Map<string, number>();
  return {
    accept(code: string): boolean {
      const now = Date.now();
      for (const [seen, at] of lastSeen) {
        if (now - at >= windowMs) lastSeen.delete(seen);
      }
      const isRepeat = lastSeen.has(code);
      lastSeen.set(code, now);
      return !isRepeat;
    },
  };
}
