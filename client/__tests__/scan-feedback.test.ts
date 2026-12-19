import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

interface Tone {
  type: string;
  frequency: number;
  start: number;
  stop: number;
}

const tones: Tone[] = [];
let contextsCreated = 0;
let resumes = 0;

class FakeAudioContext {
  state: "suspended" | "running" = "suspended";
  currentTime = 10;
  destination = {};
  constructor() {
    contextsCreated += 1;
  }
  resume() {
    resumes += 1;
    this.state = "running";
    return Promise.resolve();
  }
  createGain() {
    return {
      gain: { value: 0, setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
      connect: () => ({ connect: vi.fn() }),
    };
  }
  createOscillator() {
    const tone: Tone = { type: "", frequency: 0, start: -1, stop: -1 };
    return {
      set type(value: string) {
        tone.type = value;
      },
      frequency: {
        setValueAtTime: (value: number) => {
          tone.frequency = value;
        },
      },
      connect: vi.fn(),
      start: (at: number) => {
        tone.start = at;
        tones.push(tone);
      },
      stop: (at: number) => {
        tone.stop = at;
      },
    };
  }
}

async function loadModule() {
  vi.resetModules();
  return import("@/lib/pos/scan-feedback");
}

describe("scan feedback", () => {
  beforeEach(() => {
    tones.length = 0;
    contextsCreated = 0;
    resumes = 0;
    vi.stubGlobal("AudioContext", FakeAudioContext);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("plays nothing before the audio is primed by a tap", async () => {
    const { playScanFeedback } = await loadModule();
    playScanFeedback("success", { sound: true });
    expect(tones).toEqual([]);
  });

  it("primes one shared context and plays a short high square beep on success", async () => {
    const { primeScanAudio, playScanFeedback } = await loadModule();
    primeScanAudio();
    primeScanAudio();
    expect(contextsCreated).toBe(1);
    expect(resumes).toBeGreaterThanOrEqual(1);

    playScanFeedback("success", { sound: true });
    expect(tones).toHaveLength(1);
    expect(tones[0]).toMatchObject({ type: "square", frequency: 1800 });
    expect(tones[0].stop - tones[0].start).toBeCloseTo(0.09);
  });

  it("plays two descending low tones on error", async () => {
    const { primeScanAudio, playScanFeedback } = await loadModule();
    primeScanAudio();
    playScanFeedback("error", { sound: true });
    expect(tones.map((t) => t.frequency)).toEqual([420, 300]);
    expect(tones[1].start).toBeGreaterThanOrEqual(tones[0].stop);
  });

  it("stays silent when sound is off but still vibrates", async () => {
    const vibrate = vi.fn();
    vi.stubGlobal("navigator", { ...navigator, vibrate });
    const { primeScanAudio, playScanFeedback } = await loadModule();
    primeScanAudio();
    playScanFeedback("success", { sound: false });
    playScanFeedback("error", { sound: false });
    expect(tones).toEqual([]);
    expect(vibrate.mock.calls).toEqual([[40], [[60, 60, 60]]]);
  });

  it("does not throw where vibrate and Web Audio are missing", async () => {
    vi.stubGlobal("AudioContext", undefined);
    vi.stubGlobal("navigator", { userAgent: "iPhone" });
    const { primeScanAudio, playScanFeedback } = await loadModule();
    expect(() => {
      primeScanAudio();
      playScanFeedback("error", { sound: true });
    }).not.toThrow();
  });
});
