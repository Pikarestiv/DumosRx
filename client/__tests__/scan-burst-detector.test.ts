import { describe, expect, it } from "vitest";
import { createScanBurstDetector, SCAN_BURST_MAX_KEY_GAP_MS } from "@/lib/hooks/use-scan-burst";

function typeKeys(keys: string[], gapMs: number, start = 1000) {
  const detector = createScanBurstDetector();
  let at = start;
  let result: string | null = null;
  for (const key of keys) {
    result = detector.onKey({ key }, at);
    at += gapMs;
  }
  return result;
}

describe("createScanBurstDetector", () => {
  const scan = [..."4006381333931", "Enter"];

  it("reports the scanned code when digits arrive faster than the threshold and end in Enter", () => {
    expect(typeKeys(scan, 5)).toBe("4006381333931");
    expect(typeKeys(scan, SCAN_BURST_MAX_KEY_GAP_MS)).toBe("4006381333931");
  });

  it("treats human-speed typing followed by Enter as an ordinary Enter", () => {
    expect(typeKeys(scan, SCAN_BURST_MAX_KEY_GAP_MS + 1)).toBeNull();
  });

  it("ignores an Enter with nothing typed before it and a too-short burst", () => {
    expect(typeKeys(["Enter"], 5)).toBeNull();
    expect(typeKeys([..."12", "Enter"], 5)).toBeNull();
  });

  it("only keeps the fast tail when a scan follows slow typing", () => {
    const detector = createScanBurstDetector();
    detector.onKey({ key: "a" }, 0);
    detector.onKey({ key: "b" }, 500);
    let at = 1000;
    for (const key of "96385074") detector.onKey({ key }, (at += 5));
    expect(detector.onKey({ key: "Enter" }, at + 5)).toBe("96385074");
  });

  it("never treats a modified Enter (submit shortcut) as a scan", () => {
    const detector = createScanBurstDetector();
    let at = 0;
    for (const key of "96385074") detector.onKey({ key }, (at += 5));
    expect(detector.onKey({ key: "Enter", ctrlKey: true }, at + 5)).toBeNull();
  });
});
