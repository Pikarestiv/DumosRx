import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { renderHook } from "@testing-library/react";
import { NOTIFICATION_CHIME_CATEGORIES, playNotificationChime } from "@/lib/notifications/chime";
import { useNotificationChime } from "@/lib/store/use-notification-chime";
import { useNewNotificationChime } from "@/lib/hooks/use-new-notification-chime";

const contexts: FakeAudioContext[] = [];

class FakeAudioContext {
  currentTime = 0;
  destination = {};
  started = 0;
  constructor() {
    contexts.push(this);
  }
  createGain() {
    return { connect: () => {}, gain: { setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} } };
  }
  createOscillator() {
    return { frequency: { value: 0 }, connect: () => {}, start: () => { this.started += 1; }, stop: () => {} };
  }
  resume() {
    return Promise.resolve();
  }
  close() {
    return Promise.resolve();
  }
}

describe("every notification sound goes through the chime setting", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    contexts.length = 0;
    localStorage.clear();
    vi.stubGlobal("AudioContext", FakeAudioContext);
    useNotificationChime.setState({ chimeEnabled: true });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it.each(NOTIFICATION_CHIME_CATEGORIES)("plays the %s chime exactly once when the chime is on", (category) => {
    expect(playNotificationChime(category)).toBe(true);
    expect(contexts).toHaveLength(1);
    expect(contexts[0].started).toBe(2);
  });

  it.each(NOTIFICATION_CHIME_CATEGORIES)("stays silent for %s when the chime is off", (category) => {
    useNotificationChime.setState({ chimeEnabled: false });
    expect(playNotificationChime(category)).toBe(false);
    expect(contexts).toHaveLength(0);
  });

  it("swallows an autoplay refusal from the constructor or from resume", async () => {
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    vi.stubGlobal("AudioContext", class { constructor() { throw new DOMException("not allowed", "NotAllowedError"); } });
    expect(playNotificationChime("notification")).toBe(false);
    vi.stubGlobal("AudioContext", class extends FakeAudioContext {
      resume() { return Promise.reject(new DOMException("not allowed", "NotAllowedError")); }
    });
    expect(() => playNotificationChime("online_order")).not.toThrow();
    await vi.runAllTimersAsync();
    process.off("unhandledRejection", unhandled);
    expect(unhandled).not.toHaveBeenCalled();
  });

  it("does nothing where the browser has no Web Audio", () => {
    vi.stubGlobal("AudioContext", undefined);
    expect(playNotificationChime("notification")).toBe(false);
  });
});

describe("new bell notifications chime once on arrival", () => {
  beforeEach(() => {
    contexts.length = 0;
    localStorage.clear();
    vi.stubGlobal("AudioContext", FakeAudioContext);
    useNotificationChime.setState({ chimeEnabled: true });
  });
  afterEach(() => vi.unstubAllGlobals());

  const mount = (ids: string[], ready = true, storeId: string | null = "s1") =>
    renderHook((props: { ids: string[]; ready: boolean; storeId: string | null }) => useNewNotificationChime(props), {
      initialProps: { ids, ready, storeId },
    });

  it("seeds silently on the first load, then chimes once for an id that appears later", () => {
    const { rerender } = mount(["n1", "n2"]);
    expect(contexts).toHaveLength(0);
    rerender({ ids: ["n1", "n2", "n3"], ready: true, storeId: "s1" });
    expect(contexts).toHaveLength(1);
    rerender({ ids: ["n1", "n2", "n3"], ready: true, storeId: "s1" });
    rerender({ ids: ["n2", "n3"], ready: true, storeId: "s1" });
    expect(contexts).toHaveLength(1);
  });

  it("chimes for the first notification a store has ever had", () => {
    const { rerender } = mount([]);
    rerender({ ids: ["n1"], ready: true, storeId: "s1" });
    expect(contexts).toHaveLength(1);
  });

  it("waits until every source has loaded before seeding, so slow sources don't chime", () => {
    const { rerender } = mount(["b1"], false);
    rerender({ ids: ["b1", "cloud1"], ready: true, storeId: "s1" });
    expect(contexts).toHaveLength(0);
  });

  it("remembers what it already chimed for across a reload", () => {
    const first = mount(["n1"]);
    first.rerender({ ids: ["n1", "n2"], ready: true, storeId: "s1" });
    first.unmount();
    mount(["n1", "n2"]);
    expect(contexts).toHaveLength(1);
  });

  it("chimes for nothing when the chime is off, and does not re-chime once it is back on", () => {
    useNotificationChime.setState({ chimeEnabled: false });
    const { rerender } = mount(["n1"]);
    rerender({ ids: ["n1", "n2"], ready: true, storeId: "s1" });
    useNotificationChime.setState({ chimeEnabled: true });
    rerender({ ids: ["n1", "n2"], ready: true, storeId: "s1" });
    expect(contexts).toHaveLength(0);
  });

  it("stays quiet without a store", () => {
    const { rerender } = mount(["n1"], true, null);
    rerender({ ids: ["n1", "n2"], ready: true, storeId: null });
    expect(contexts).toHaveLength(0);
  });
});

describe("no sound is played outside the sanctioned modules", () => {
  const CLIENT_ROOT = resolve(__dirname, "..");
  const ALLOWED = new Set(["lib/notifications/chime.ts", "lib/pos/scan-feedback.ts"]);
  const SOUND = /new Audio\(|AudioContext|createOscillator|HTMLAudioElement|<audio\b/;

  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) return walk(path);
      return /\.(ts|tsx)$/.test(name) ? [path] : [];
    });

  it("finds Web Audio only in the notification chime and the scan beep", () => {
    const offenders = ["app", "components", "hooks", "lib"]
      .flatMap((dir) => walk(join(CLIENT_ROOT, dir)))
      .map((path) => relative(CLIENT_ROOT, path))
      .filter((path) => !ALLOWED.has(path) && SOUND.test(readFileSync(join(CLIENT_ROOT, path), "utf8")));
    expect(offenders).toEqual([]);
  });
});
