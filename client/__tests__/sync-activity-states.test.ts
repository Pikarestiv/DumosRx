import { describe, it, expect } from "vitest";
import { classifyFailure } from "@/lib/utils/sync-failure";
import { buildStuckCards, queuedState } from "@/lib/utils/sync-activity";
import { deriveSyncHeadline, nextScheduledSync, type HeadlineInput } from "@/lib/utils/sync-headline";
import { describeChange } from "@/lib/utils/sync-activity-labels";
import type { RecordDetail } from "@/lib/db/queries/sync-activity";

const FK = "[REPORTED] SQLSTATE[23000]: Integrity constraint violation: 1451 Cannot delete or update a parent row";
const NOW = Date.parse("2026-12-23T12:00:00.000Z");

describe("classifyFailure: only the reason makes a change stuck", () => {
  it.each([
    ["500 from the server", "SQLSTATE[40001]: Serialization failure: deadlock", false, "server"],
    ["a timeout", "The request timed out", false, "network"],
    ["a 429", "429 Too Many Requests", false, "throttled"],
    ["offline fetch", "Failed to fetch", false, "network"],
    ["a refused delete", FK, true, "conflict"],
    ["a child row whose parent has not synced yet", "SQLSTATE[23000]: Integrity constraint violation: 1452 Cannot add or update a child row", false, "unknown"],
    ["a refused write", "[REPORTED] forbidden", true, "forbidden"],
    ["an older app", "schema_mismatch", true, "app_update"],
    ["an ended session", "Unauthenticated.", true, "session"],
  ])("%s", (_label, raw, stuck, cause) => {
    expect(classifyFailure(raw, 1)).toMatchObject({ stuck, cause });
  });

  it("treats an unknown reason as retrying until the automatic attempts run out", () => {
    expect(classifyFailure("something odd", 4)).toMatchObject({ stuck: false, cause: "unknown" });
    expect(classifyFailure("something odd", 5)).toMatchObject({ stuck: true, cause: "unknown" });
  });

  it("never calls a change stuck because of its age or attempts alone", () => {
    expect(classifyFailure(null, 99)).toBeNull();
    expect(classifyFailure("", 99)).toBeNull();
    expect(queuedState({ last_error: null, retry_count: 0, next_retry_at: null }, false, NOW)).toBe("waiting");
  });
});

describe("queuedState", () => {
  it("is sending only while a sync runs and the backoff has passed, so a crashed sync shows no spinner", () => {
    const due = { last_error: "Failed to fetch", retry_count: 2, next_retry_at: "2026-12-23T11:00:00.000Z" };
    const later = { ...due, next_retry_at: "2026-12-23T13:00:00.000Z" };
    expect(queuedState(due, true, NOW)).toBe("sending");
    expect(queuedState(due, false, NOW)).toBe("retrying");
    expect(queuedState(later, true, NOW)).toBe("retrying");
    expect(queuedState({ ...due, last_error: FK }, true, NOW)).toBe("stuck");
  });
});

describe("buildStuckCards", () => {
  const group = (over: Partial<Parameters<typeof buildStuckCards>[0][number]>) => ({
    table_name: "stock_batches",
    operation: "DELETE",
    last_error: FK,
    attempts: 24,
    count: 1,
    oldest: "2026-12-22T12:46:25.000Z",
    ...over,
  });

  it("turns five refused stock batch deletions into one card", () => {
    const cards = buildStuckCards(
      [group({ count: 3 }), group({ count: 2, last_error: `${FK} (id 2)` })],
      () => "1 day ago",
    );

    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({
      title: "5 deleted stock batches weren't accepted",
      body: "Deleted 1 day ago. They conflict with data in the cloud, and trying again won't help. Send us a report and we'll fix it.",
      fix: "support",
      count: 5,
    });
    expect(cards[0].body).not.toMatch(/SQLSTATE|stock_batches/);
  });

  it("puts every change held by an ended session on one card whatever its table", () => {
    const cards = buildStuckCards(
      [group({ table_name: "sales", operation: "INSERT", last_error: "Unauthenticated.", count: 30 }), group({ last_error: "Unauthenticated.", count: 10 })],
      () => "now",
    );
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ title: "Sign in to keep syncing", count: 40, fix: "sign_in" });
  });

  it("leaves retryable failures out of Needs you", () => {
    expect(buildStuckCards([group({ last_error: "Failed to fetch" })], () => "")).toEqual([]);
    expect(buildStuckCards([], () => "")).toEqual([]);
  });
});

describe("deriveSyncHeadline", () => {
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

  it("uses singular copy and counts cards, not records", () => {
    const h = deriveSyncHeadline({ ...base, stuckCards: 1, stuckChanges: 5, visible: 5 });
    expect(h).toMatchObject({ kind: "stuck", title: "1 thing needs you", sentence: "Everything is saved on this device.", badge: "1 stuck", tone: "amber" });
  });

  it("keeps offline grey and lets a stuck change outrank it", () => {
    expect(deriveSyncHeadline({ ...base, online: false, visible: 47, queued: 47 })).toMatchObject({ kind: "offline", tone: "grey", badge: "Offline · 47" });
    expect(deriveSyncHeadline({ ...base, online: false, stuckCards: 2, visible: 7 }).kind).toBe("stuck");
  });

  it("orders sign in, syncing, unreachable, scheduled and up to date as designed", () => {
    expect(deriveSyncHeadline({ ...base, sessionEnded: true, stuckCards: 2, visible: 12 }).title).toBe("Sign in to keep syncing");
    expect(deriveSyncHeadline({ ...base, syncing: true, progress: { sent: 9, total: 14 }, visible: 5 }).title).toBe("Sending 9 of 14 changes");
    expect(deriveSyncHeadline({ ...base, lastAttemptFailed: true, visible: 7, queued: 7 }).title).toBe("We can't reach DumosRx right now");
    expect(deriveSyncHeadline({ ...base, visible: 7, queued: 7, nextSyncAt: "x" }).title).toBe("Next sync at 5:30 PM");
    expect(deriveSyncHeadline({ ...base, visible: 1, queued: 1 }).sentence).toBe("1 change is saved on this device. Press Sync now to send it.");
    expect(deriveSyncHeadline(base)).toMatchObject({ kind: "up_to_date", badge: null });
  });

  it("is not up to date while hidden background records are still queued", () => {
    expect(deriveSyncHeadline({ ...base, visible: 0, queued: 2 }).kind).toBe("waiting");
  });

  it("tells an owner whose plan has no cloud sync the truth, calmly, with a way to Billing", () => {
    expect(deriveSyncHeadline({ ...base, planRefusal: "sync_disabled", canManageBilling: true })).toEqual({
      kind: "disabled",
      tone: "grey",
      title: "Cloud sync isn't included in your plan",
      sentence: "Your work is saved on this device. Upgrade to back it up and sync other devices.",
      badge: "Sync off",
      badgeShort: null,
      fix: "billing",
    });
  });

  it("counts queued changes for a plan without cloud sync and never makes them stuck or unreachable", () => {
    const h = deriveSyncHeadline({ ...base, planRefusal: "sync_disabled", canManageBilling: true, lastAttemptFailed: true, visible: 3, queued: 3 });
    expect(h).toMatchObject({ kind: "disabled", tone: "grey", badge: "Sync off" });
    expect(h.sentence).toBe("3 changes are saved on this device. Upgrade to back them up and sync other devices.");
  });

  it("sends staff who can't open Billing to the owner, with no Billing fix", () => {
    const h = deriveSyncHeadline({ ...base, planRefusal: "sync_disabled", canManageBilling: false, visible: 1, queued: 1 });
    expect(h.sentence).toBe("1 change is saved on this device. Ask the owner to upgrade the plan to back it up and sync other devices.");
    expect(h.fix).toBeUndefined();
  });

  it("names a store paused by the plan's store limit", () => {
    expect(deriveSyncHeadline({ ...base, planRefusal: "store_limit_exceeded", canManageBilling: true })).toMatchObject({
      kind: "disabled",
      title: "This store is over your plan's store limit",
      sentence: "Your work is saved on this device. Upgrade to sync this store again.",
      fix: "billing",
    });
  });

  it("still says unreachable for a real network or server failure", () => {
    expect(deriveSyncHeadline({ ...base, planRefusal: null, lastAttemptFailed: true }).kind).toBe("unreachable");
  });
});

describe("nextScheduledSync", () => {
  it("is the last sync plus the interval, and null for instant or switched-off sync", () => {
    expect(nextScheduledSync("2026-12-23T11:50:00.000Z", true, 15, NOW)).toBe("2026-12-23T12:05:00.000Z");
    expect(nextScheduledSync("2026-12-23T11:50:00.000Z", true, 0, NOW)).toBeNull();
    expect(nextScheduledSync("2026-12-23T11:50:00.000Z", false, 15, NOW)).toBeNull();
  });
});

describe("describeChange", () => {
  const detail = (over: Partial<RecordDetail & { operation: string }>): RecordDetail & { operation: string } => ({
    table_name: "sales",
    record_id: "abcdef123456",
    record_name: null,
    amount: null,
    item_count: null,
    quantity: null,
    movement_type: null,
    staff_name: null,
    operation: "INSERT",
    ...over,
  });
  const money = (n: number) => `₦${n.toLocaleString("en-NG")}`;

  it("labels a sale by its amount, items and cashier", () => {
    expect(describeChange(detail({ amount: 4200, item_count: 3, staff_name: "Ada" }), money)).toMatchObject({
      title: "Sale · ₦4,200",
      detail: ["3 items", "Ada"],
    });
  });

  it("labels stock received and a deleted batch with its name", () => {
    expect(describeChange(detail({ table_name: "stock_movements", movement_type: "purchase", quantity: 24, record_name: "peak milk full cream 400g" }), money).title)
      .toBe("Stock received · Peak Milk Full Cream 400g");
    expect(describeChange(detail({ table_name: "stock_batches", operation: "DELETE", record_name: "test paracetamol 500mg · Opening Stock" }), money).title)
      .toBe("Deleted stock batch · Test Paracetamol 500mg · Opening Stock");
  });

  it("falls back to the type and a short id", () => {
    expect(describeChange(detail({ table_name: "expenses" }), money).title).toBe("New expense · abcdef12");
  });
});

describe("isCountedQueueChange", () => {
  it("skips a refresh for activity-log-only writes and keeps it for anything counted", async () => {
    const { isCountedQueueChange } = await import("@/lib/hooks/use-sync-summary");
    expect(isCountedQueueChange(["audit_logs"])).toBe(false);
    expect(isCountedQueueChange(["audit_logs", "sales"])).toBe(true);
    expect(isCountedQueueChange([])).toBe(true);
  });
});
