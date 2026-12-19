import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { CAMERA_DUPLICATE_WINDOW_MS, createCameraDedupe } from "@/lib/pos/camera-dedupe";

describe("camera duplicate window", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-19T10:00:00Z"));
  });
  afterEach(() => vi.useRealTimers());

  it("accepts a code once while it is held in frame, however often it decodes", () => {
    const dedupe = createCameraDedupe();
    expect(dedupe.accept("123")).toBe(true);
    for (let i = 0; i < 30; i++) {
      vi.advanceTimersByTime(100);
      expect(dedupe.accept("123")).toBe(false);
    }
  });

  it("accepts the same code again after it has been out of frame for the full window", () => {
    const dedupe = createCameraDedupe();
    dedupe.accept("123");
    vi.advanceTimersByTime(CAMERA_DUPLICATE_WINDOW_MS - 1);
    expect(dedupe.accept("123")).toBe(false);
    vi.advanceTimersByTime(CAMERA_DUPLICATE_WINDOW_MS);
    expect(dedupe.accept("123")).toBe(true);
  });

  it("keeps different codes independent", () => {
    const dedupe = createCameraDedupe();
    expect(dedupe.accept("123")).toBe(true);
    expect(dedupe.accept("456")).toBe(true);
    vi.advanceTimersByTime(10);
    expect(dedupe.accept("123")).toBe(false);
  });

  it("honours a custom window", () => {
    const dedupe = createCameraDedupe(200);
    dedupe.accept("123");
    vi.advanceTimersByTime(200);
    expect(dedupe.accept("123")).toBe(true);
  });
});
