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

const SKIP_REASONS = new Map<CatalogBulkSkipReason, (count: number) => string>([
  ["already_grouped", (n) => `${n} already matched`],
  ["already_ignored", (n) => `${n} already ignored`],
  ["already_separate", (n) => `${n} already kept separate`],
  ["not_possible", (n) => `${n} ${n === 1 ? "was" : "were"} not ${n === 1 ? "a possible match" : "possible matches"}`],
  ["no_candidate", (n) => `${n} had no candidate`],
  ["ambiguous_candidates", (n) => `${n} had several candidates`],
]);

export const bulkErrorMessage = (code: string | null) => (code ? BULK_ERRORS.get(code) : undefined) ?? BULK_REJECTED;

export function skippedSummary(skipped: CatalogBulkResult["skipped"]): string | undefined {
  if (skipped.length === 0) return undefined;
  const counts = new Map<CatalogBulkSkipReason, number>();
  for (const { reason } of skipped) counts.set(reason, (counts.get(reason) ?? 0) + 1);
  const parts = [...counts].map(([reason, n]) => SKIP_REASONS.get(reason)?.(n) ?? `${n} not applied`);
  return `${skipped.length} skipped (${parts.join(", ")})`;
}
