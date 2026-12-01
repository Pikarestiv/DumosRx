import { describe, it, expect } from "vitest";
import { rebaseCountsEnteredDuringSync } from "@/components/stock-batch/audit-sync-diff";
import {
  applyCountBaseline,
  applyOptimisticCount,
  toStockAuditSubmissions,
} from "@/components/stock-batch/audit-derivations";
import {
  confirmAuditSyncConflict,
  selectAuditSyncConflicts,
} from "@/components/stock-batch/audit-sync-conflicts";
import type { AuditItem } from "@/components/stock-batch/stock-audits";
import type { ProductWithDetails } from "@/lib/types/product";

function row(id: string, patch: Partial<AuditItem> = {}): AuditItem {
  return { id, name: `Product ${id}`, sku: id, category: "c", systemQty: 10, baselineQty: 10, ...patch };
}

function pulled(...pairs: [string, number][]): ProductWithDetails[] {
  return pairs.map(([id, qty]) => ({ id, name: `Product ${id}`, stock_quantity: qty }) as ProductWithDetails);
}

describe("rebaseCountsEnteredDuringSync guard", () => {
  it("flags a typed count whose system quantity moved, keeping the entered figure and showing the new system quantity", () => {
    const items = [row("a", { countedQty: 6, counted: true })];
    const [a] = rebaseCountsEnteredDuringSync(items, pulled(["a", 4]), new Set(["a"]));

    expect(a).toMatchObject({ countedQty: 6, counted: true, systemQty: 4, syncConflictPreviousQty: 10 });
    expect(selectAuditSyncConflicts([a]).map((i) => i.id)).toEqual(["a"]);
  });

  it("never moves a ticked 'matches' row to the new system quantity", () => {
    const items = [row("a", { countedQty: 10, counted: true })];
    const [a] = rebaseCountsEnteredDuringSync(items, pulled(["a", 7]), new Set(["a"]));

    expect(a.countedQty).toBe(10);
    expect(a.systemQty).toBe(7);
    expect(a.syncConflictPreviousQty).toBe(10);
  });

  it("flags a blind-count row the same way, since the counter never saw either system figure", () => {
    const items = [row("a", { countedQty: 3, counted: true })];
    const [a] = rebaseCountsEnteredDuringSync(items, pulled(["a", 9]), new Set(["a"]));

    expect(a).toMatchObject({ countedQty: 3, systemQty: 9, syncConflictPreviousQty: 10 });
  });

  it("leaves the sheet untouched when the pull changed nothing", () => {
    const items = [row("a", { countedQty: 6, counted: true })];
    const next = rebaseCountsEnteredDuringSync(items, pulled(["a", 10]), new Set(["a"]));

    expect(next).toBe(items);
    expect(selectAuditSyncConflicts(next)).toEqual([]);
  });

  it("flags every moved row counted during the sync and nothing else", () => {
    const items = [
      row("a", { countedQty: 6, counted: true }),
      row("b", { countedQty: 10, counted: true }),
      row("c", { countedQty: 2, counted: true }),
      row("d"),
      row("e", { countedQty: 5, counted: true }),
    ];
    const next = rebaseCountsEnteredDuringSync(
      items,
      pulled(["a", 4], ["b", 12], ["c", 10], ["d", 1], ["e", 0]),
      new Set(["a", "b", "c"]),
    );

    expect(selectAuditSyncConflicts(next).map((i) => i.id)).toEqual(["a", "b"]);
    expect(next[3]).toBe(items[3]);
    expect(next[4]).toBe(items[4]);
  });

  it("keeps a row whose product vanished from the pull exactly as counted", () => {
    const items = [row("a", { countedQty: 6, counted: true })];
    expect(rebaseCountsEnteredDuringSync(items, pulled(), new Set(["a"]))).toBe(items);
  });

  it("submits the confirmed figure against the new system quantity once every flag is confirmed", () => {
    let items = rebaseCountsEnteredDuringSync(
      [row("a", { countedQty: 6, counted: true }), row("b", { countedQty: 10, counted: true })],
      pulled(["a", 4], ["b", 12]),
      new Set(["a", "b"]),
    );
    expect(selectAuditSyncConflicts(items)).toHaveLength(2);

    items = confirmAuditSyncConflict(items, "a");
    expect(selectAuditSyncConflicts(items).map((i) => i.id)).toEqual(["b"]);

    items = confirmAuditSyncConflict(items, "b");
    expect(selectAuditSyncConflicts(items)).toEqual([]);
    expect(
      toStockAuditSubmissions(items).map((s) => [s.productId, s.countedQty, s.baselineQty]),
    ).toEqual([
      ["a", 6, 4],
      ["b", 10, 12],
    ]);
  });

  it("clears the flag when the counter re-enters the row instead of confirming", () => {
    const flagged = rebaseCountsEnteredDuringSync(
      [row("a", { countedQty: 6, counted: true })],
      pulled(["a", 4]),
      new Set(["a"]),
    );
    const optimistic = applyOptimisticCount(flagged, "a", 5);
    expect(selectAuditSyncConflicts(optimistic)).toEqual([]);
    const settled = applyCountBaseline(optimistic, "a", 5, 4);
    expect(settled[0]).toMatchObject({ countedQty: 5, baselineQty: 4 });
    expect(selectAuditSyncConflicts(settled)).toEqual([]);
  });

  it("stops blocking review once a flagged row's product is deleted, since that row is never submitted", () => {
    const flagged = rebaseCountsEnteredDuringSync(
      [row("a", { countedQty: 6, counted: true }), row("b", { countedQty: 3, counted: true })],
      pulled(["a", 4], ["b", 1]),
      new Set(["a", "b"]),
    );
    const afterDelete = flagged.map((i) => (i.id === "a" ? { ...i, isDeleted: true } : i));

    expect(selectAuditSyncConflicts(afterDelete).map((i) => i.id)).toEqual(["b"]);
    expect(toStockAuditSubmissions(afterDelete).map((s) => s.productId)).toEqual(["b"]);
  });

  it("confirms a flag without restamping when the row was counted", () => {
    const flagged = rebaseCountsEnteredDuringSync(
      [row("a", { countedQty: 6, counted: true, countedAt: "2026-12-01T10:00:00.000Z" })],
      pulled(["a", 4]),
      new Set(["a"]),
    );
    const [confirmed] = confirmAuditSyncConflict(flagged, "a");
    expect(confirmed).toMatchObject({ countedQty: 6, counted: true, countedAt: "2026-12-01T10:00:00.000Z", baselineQty: 4 });
    expect(confirmed.syncConflictPreviousQty).toBeUndefined();
  });
});
