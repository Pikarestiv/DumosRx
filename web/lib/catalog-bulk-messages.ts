import type { CatalogBulkResult, CatalogBulkSkipReason } from "@/lib/types/admin-catalog";

export const BULK_REJECTED = "That selection can't be applied. Check it and try again.";
export const BATCH_ALREADY_REVERTED = "This batch was already undone.";
export const BATCH_MISSING = "This batch no longer exists.";

const BULK_ERRORS = new Map<string, string>([
  ["duplicate_items", "The same store product was selected twice. Clear the selection and try again."],
  ["unknown_observation", "One of the selected store products is no longer in the list. Refresh and try again."],
  ["unknown_variant", "The chosen catalog entry no longer exists. Refresh and try again."],
  ["invalid_item_count", "Select between 1 and 50 store products."],
]);

const SKIP_REASONS = new Map<CatalogBulkSkipReason, string>([
  ["already_grouped", "already matched"],
  ["already_ignored", "already ignored"],
  ["already_separate", "already kept separate from its candidates"],
  ["not_possible", "not a possible match"],
  ["no_candidate", "no candidate to match"],
  ["ambiguous_candidates", "with several candidates"],
]);

export const bulkErrorMessage = (code: string | null) => (code ? BULK_ERRORS.get(code) : undefined) ?? BULK_REJECTED;

export function skippedSummary(skipped: CatalogBulkResult["skipped"]): string | undefined {
  if (skipped.length === 0) return undefined;
  const counts = new Map<string, number>();
  for (const { reason } of skipped) {
    const words = SKIP_REASONS.get(reason) ?? "not applied";
    counts.set(words, (counts.get(words) ?? 0) + 1);
  }
  return `${skipped.length} skipped (${[...counts].map(([words, n]) => `${n} ${words}`).join(", ")})`;
}
