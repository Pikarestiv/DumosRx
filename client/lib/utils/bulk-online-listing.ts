import { capPlanNames, type ListingCapState } from "@/lib/utils/storefront-entitlements";

export interface BulkListingPreview {
  toList: number;
  controlled: number;
  listed: number;
}

export interface BulkListingResult {
  changed: number;
  skippedCap: number;
  skippedControlled: number;
}

const REFRESH_NOTE = "Your storefront page updates at its next refresh, which can take a while.";

const count = (value: number) => value.toLocaleString("en-US");
const products = (value: number) => `${count(value)} product${value === 1 ? "" : "s"}`;

export function bulkListTitle(preview: BulkListingPreview): string {
  return `List all ${products(preview.toList)} on your online store?`;
}

export function bulkRemoveTitle(preview: BulkListingPreview): string {
  return `Remove all ${products(preview.listed)} from your online store?`;
}

export function bulkListDescription(preview: BulkListingPreview, cap: ListingCapState): string {
  const parts: string[] = [];
  if (cap.applies && cap.cap !== null && cap.remaining !== null && cap.remaining < preview.toList) {
    const alreadyListed = cap.listed > 0 ? ` and ${count(cap.listed)} are already listed` : "";
    parts.push(
      `Your ${capPlanNames(cap.tier).plan} plan lists up to ${count(cap.cap)}${alreadyListed}, so the first ${count(cap.remaining)} will be listed and the rest skipped.`,
    );
  }
  if (preview.controlled > 0) {
    const noun = preview.controlled === 1 ? "controlled substance" : "controlled substances";
    parts.push(`${count(preview.controlled)} ${noun} will be skipped: they can't be sold online.`);
  }
  parts.push(REFRESH_NOTE);
  return parts.join(" ");
}

export function bulkListResultText(result: BulkListingResult, cap: { cap: number | null; tier?: string }): string {
  const skipped = result.skippedCap + result.skippedControlled;
  if (skipped === 0) return `${products(result.changed)} listed on your online store`;

  const reasons: string[] = [];
  if (result.skippedCap > 0 && cap.cap !== null) {
    reasons.push(`your ${capPlanNames(cap.tier).plan} plan lists up to ${count(cap.cap)}`);
  }
  if (result.skippedControlled > 0) {
    const subject = result.skippedControlled === 1 ? "1 is a controlled substance" : `${count(result.skippedControlled)} are controlled substances`;
    reasons.push(`${subject}, which can't be sold online`);
  }
  return `${products(result.changed)} listed, ${count(skipped)} skipped: ${reasons.join("; ")}.`;
}

export function bulkRemoveResultText(changed: number): string {
  return `${products(changed)} removed from your online store`;
}
