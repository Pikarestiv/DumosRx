import { describe, it, expect } from "vitest";
import { getGreeting } from "@/components/dashboard/header-page-heading";
import { deriveSyncHeadline, withStaleSync, type HeadlineInput } from "@/lib/utils/sync-headline";

const at = (h: number, m: number) => new Date(2026, 11, 29, h, m);

describe("getGreeting", () => {
  it.each([
    [0, 0, "Good morning,"],
    [11, 59, "Good morning,"],
    [12, 0, "Good afternoon,"],
    [12, 30, "Good afternoon,"],
    [16, 59, "Good afternoon,"],
    [17, 0, "Good evening,"],
    [23, 59, "Good evening,"],
  ])("%i:%i is %s", (h, m, greeting) => {
    expect(getGreeting(at(h, m))).toBe(greeting);
  });
});

describe("stale last sync on the header button", () => {
  const NOW = Date.parse("2026-12-29T12:00:00.000Z");
  const daysAgo = (d: number) => new Date(NOW - d * 86_400_000).toISOString();
  const base: HeadlineInput = {
    impersonating: false,
    linked: true,
    sessionEnded: false,
    stuckCards: 0,
    stuckChanges: 0,
    online: true,
    syncing: false,
    progress: null,
    lastAttemptFailed: false,
    visible: 0,
    queued: 0,
    nextSyncAt: null,
    formatTime: () => "5:30 PM",
  };
  const badge = (input: Partial<HeadlineInput>, lastSyncAt: string | null) => {
    const merged = { ...base, ...input };
    return withStaleSync(deriveSyncHeadline(merged), merged.visible, lastSyncAt, NOW);
  };

  it("says how long ago the last sync was once it is more than a day old", () => {
    const h = badge({}, daysAgo(3));
    expect(h).toMatchObject({ kind: "up_to_date", badge: "Synced 3 days ago", badgeShort: "3 days ago", tone: "grey" });
  });

  it("stays icon-only up to exactly one day", () => {
    expect(badge({}, daysAgo(1))).toMatchObject({ badge: null, tone: "emerald" });
    expect(badge({}, daysAgo(0.5))).toMatchObject({ badge: null });
  });

  it("is not stale when the device has never synced or the time is unreadable", () => {
    expect(badge({}, null).badge).toBeNull();
    expect(badge({}, "not a date").badge).toBeNull();
  });

  it("replaces the bare offline and unreachable badges, which carry no count", () => {
    expect(badge({ online: false }, daysAgo(3)).badge).toBe("Synced 3 days ago");
    expect(badge({ lastAttemptFailed: true }, daysAgo(3)).badge).toBe("Synced 3 days ago");
  });

  it("keeps the count when changes are waiting, and never hides stuck or sign-in states", () => {
    expect(badge({ online: false, visible: 4 }, daysAgo(3)).badge).toBe("Offline · 4");
    expect(badge({ stuckCards: 1, stuckChanges: 1, visible: 1 }, daysAgo(3)).badge).toBe("1 stuck");
    expect(badge({ sessionEnded: true }, daysAgo(3)).badge).toBe("Sign in");
    expect(badge({ syncing: true }, daysAgo(3)).badge).toBe("Syncing");
  });
});
