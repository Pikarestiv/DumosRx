import type { CatalogRecentAction, CatalogRecentDecision, CatalogRecentStatus } from "@/lib/types/admin-catalog";

export const UNDO_STACKED = "This change can't be undone yet. Undo the newer related change first.";
export const ALREADY_UNDONE = "Already undone.";
export const UNDO_MISSING = "This change no longer exists.";
export const UNDO_DONE = "Undone";

const products = (count: number) => `${count} store ${count === 1 ? "product" : "products"}`;

const PHRASES = new Map<CatalogRecentAction, (count: number) => string>([
  ["ignore", (n) => `Ignored ${products(n)}`],
  ["keep_separate", (n) => `Kept ${products(n)} as separate ${n === 1 ? "product" : "products"}`],
  ["new_product", (n) => `Created ${n} new ${n === 1 ? "product" : "products"}`],
  ["confirm", (n) => `Confirmed ${n} ${n === 1 ? "match" : "matches"}`],
  ["same", () => "Matched a store product to a catalog entry"],
  ["different", () => "Kept two products separate"],
  ["override", () => "Edited a catalog field"],
  ["merge", () => "Merged catalog entries"],
  ["archive", () => "Archived a catalog entry"],
]);

const STATUS_LABELS = new Map<CatalogRecentStatus, string>([
  ["active", "Active"],
  ["reverted", "Undone"],
  ["partly_reverted", "Partly undone"],
]);

export const decisionPhrase = (entry: Pick<CatalogRecentDecision, "action" | "count">) =>
  PHRASES.get(entry.action)?.(entry.count) ?? "Changed the catalog";

export const decisionStatusLabel = (status: CatalogRecentStatus) => STATUS_LABELS.get(status) ?? "Active";

export function undoErrorMessage(error: unknown, kind: CatalogRecentDecision["kind"]): string {
  const response = (error as { response?: { status?: number; data?: { code?: unknown } } } | null)?.response;
  if (response?.status === 404) return UNDO_MISSING;
  if (response?.status !== 422) return "Something went wrong. Please try again.";
  return kind === "batch" && response.data?.code === "batch_already_reverted" ? ALREADY_UNDONE : UNDO_STACKED;
}
