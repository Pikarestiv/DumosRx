import { describe, it, expect } from "vitest";
import { appCell, recordsCell, stockCell, waitingCell } from "@/lib/admin/sync-device-cells";
import { copyErrorText, refusalErrorText, stuckItemErrorText } from "@/lib/admin/sync-copy-error";
import { syncReasonLabel, syncReasonName, syncTableName } from "@/lib/admin/sync-reasons";
import type { SyncDeviceRecords, SyncDeviceRow, SyncDeviceStock, SyncDeviceWaiting } from "@/lib/types/admin-sync-devices";

const waiting = (over: Partial<SyncDeviceWaiting> = {}): SyncDeviceWaiting => ({
  queue_depth: 0,
  stuck_count: 0,
  stuck_items: [],
  truncated: false,
  oldest_queued_seconds: null,
  reported_at: "2026-12-24T09:30:00+00:00",
  ...over,
});

const table = (name: string, device: number, server: number, verdict: "agrees" | "behind" | "diverged" = "agrees") => ({
  table: name,
  device_rows: device,
  server_rows: server,
  row_delta: device - server,
  verdict,
});

const records = (verdict: SyncDeviceRecords["verdict"], tables: SyncDeviceRecords["tables"] = []): SyncDeviceRecords => ({ verdict, tables });

const stock = (over: Partial<SyncDeviceStock>): SyncDeviceStock => ({ verdict: "agrees", quantity_delta: 0, batch_delta: 0, ...over });

describe("Waiting to send cell", () => {
  it.each([
    [null, "Not reported", "muted"],
    [waiting(), "Nothing", "muted"],
    [waiting({ queue_depth: 2 }), "2 waiting", "neutral"],
    [waiting({ queue_depth: 214, stuck_count: 120, truncated: true }), "120 stuck", "red"],
    [waiting({ queue_depth: 60, stuck_count: 50, truncated: false }), "50 or more stuck", "red"],
    [waiting({ queue_depth: 51, stuck_count: 51, truncated: true }), "51 stuck", "red"],
  ])("words %o as %s", (input, text, tone) => {
    expect(waitingCell(input)).toEqual({ text, tone });
  });
});

describe("Records cell", () => {
  it.each([
    [records("agrees"), "Match", "green"],
    [records("after_it_sends"), "After it sends", "muted"],
    [records("not_comparable"), "Old report", "muted"],
    [records("not_measured"), "Not reported", "muted"],
    [records("catching_up", [table("sales", 3097, 3098, "behind"), table("sale_items", 10, 10)]), "1 sale behind", "neutral"],
    [records("catching_up", [table("sales", 3100, 3098, "behind")]), "2 sales ahead", "neutral"],
    [records("amber", [table("sale_items", 8120, 8123, "diverged")]), "3 sale lines behind", "amber"],
    [records("catching_up", [table("sales", 1, 2, "behind"), table("stock_movements", 1, 4, "behind")]), "2 tables behind", "neutral"],
    [records("amber", [table("sales", 1, 2, "diverged"), table("customers", 1, 4, "diverged")]), "2 tables differ", "amber"],
    [records("amber", [table("products", 5, 5, "diverged")]), "1 table differs", "amber"],
  ])("words the verdict as %#", (input, text, tone) => {
    expect(recordsCell(input)).toEqual({ text, tone });
  });
});

describe("Stock cell", () => {
  it.each([
    [stock({}), "Match", "green"],
    [stock({ verdict: "after_it_sends" }), "After it sends", "muted"],
    [stock({ verdict: "not_comparable" }), "Old report", "muted"],
    [stock({ verdict: "not_measured" }), "Not reported", "muted"],
    [stock({ verdict: "amber", quantity_delta: 3 }), "3 units more", "amber"],
    [stock({ verdict: "red", quantity_delta: -2, batch_delta: -1 }), "2 units fewer", "red"],
    [stock({ verdict: "amber", quantity_delta: 1 }), "1 unit more", "amber"],
    [stock({ verdict: "amber", quantity_delta: 0.0004, batch_delta: 2 }), "2 batches more", "amber"],
    [stock({ verdict: "amber", quantity_delta: 0, batch_delta: -1 }), "1 batch fewer", "amber"],
    [stock({ verdict: "amber", quantity_delta: 2.5 }), "2.5 units more", "amber"],
  ])("words the verdict as %#", (input, text, tone) => {
    expect(stockCell(input)).toEqual({ text, tone });
  });
});

describe("App cell", () => {
  it("marks an older build from the build hash alone, whatever the version says", () => {
    expect(appCell("0.0.43", "abcdef1234", "1234567890")).toEqual({ text: "v0.0.43", tone: "amber", note: "Older build" });
    expect(appCell("0.0.42", "ABCDEF12zz", "abcdef1299")).toEqual({ text: "v0.0.42", tone: "neutral", note: null });
  });

  it("says nothing about the build when either hash is unknown or local", () => {
    expect(appCell("0.0.43", null, "abcdef12")).toMatchObject({ tone: "neutral", note: null });
    expect(appCell("0.0.43", "abcdef12", undefined)).toMatchObject({ note: null });
    expect(appCell("0.0.43", "local", "abcdef12")).toMatchObject({ note: null });
    expect(appCell(null, null, null).text).toBe("Unknown");
  });
});

describe("Copy error text", () => {
  const device = {
    device_id: "DRX-SAMPLE01",
    device_label: "Main till",
    app_version: "0.0.43",
    waiting: waiting({ reported_at: "2026-12-24T09:30:00Z" }),
  } as SyncDeviceRow;

  it("uses the first refusal time and the device's current app version for a stuck item", () => {
    const text = stuckItemErrorText(device, {
      table_name: "products",
      record_id: "3f2a91c4",
      attempts: 47,
      reason: "server_error",
      first_refused_at: "2026-12-24T09:12:00Z",
    });

    expect(text.split("\n")).toEqual([
      "Reason: server_error",
      "Table: products",
      "Record ID: 3f2a91c4",
      "Device ID: DRX-SAMPLE01 (Main till)",
      "App version: 0.0.43",
      expect.stringMatching(/^Time: 24\/12\/2026 \d\d:\d\d$/),
    ]);
  });

  it("falls back to the queue report's time when the server never matched a refusal", () => {
    const text = stuckItemErrorText(device, { table_name: "products", record_id: "r1", attempts: 5, reason: "other", first_refused_at: null });
    const fromReport = copyErrorText({ reason: "other", table: "products", recordId: "r1", deviceId: "DRX-SAMPLE01", deviceLabel: "Main till", appVersion: "0.0.43", time: "2026-12-24T09:30:00Z" });

    expect(text).toBe(fromReport);
  });

  it("says Not recorded for a refusal row from before the server kept device and version", () => {
    const text = refusalErrorText({ id: "f1", table_name: "sales", record_id: null, operation: "INSERT", reason: "version_conflict", created_at: null });

    expect(text).toContain("Record ID: Not recorded");
    expect(text).toContain("Device ID: Not recorded");
    expect(text).toContain("App version: Not recorded");
    expect(text).toContain("Time: Not recorded");
  });

  it("never prints a bare device id", () => {
    const text = refusalErrorText({ id: "f1", table_name: "sales", record_id: "s1", operation: null, reason: "server_error", created_at: null, device_id: "DRX-9", device_label: null });

    expect(text).toContain("Device ID: DRX-9 (Unnamed device)");
  });
});

describe("Reason names", () => {
  it("gives each server and device reason a short name and shows an unknown one as its slug", () => {
    expect(syncReasonName("version_conflict")).toBe("Another device changed it first");
    expect(syncReasonName("server_error")).toBe("Server error while saving");
    expect(syncReasonName("schema_mismatch")).toBe("The app and server disagree on the table's shape");
    expect(syncReasonName("brand_new_reason")).toBe("brand_new_reason");
    expect(syncReasonLabel("brand_new_reason")).toBeNull();
    expect(syncReasonLabel("toString")).toBeNull();
  });

  it("names sale_items as sale lines, not items sold", () => {
    expect(syncTableName("sale_items")).toBe("Sale lines");
    expect(syncTableName("stock_batches")).toBe("Stock batches");
  });
});
