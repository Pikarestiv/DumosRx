import { normalise } from "@/lib/utils/duplicate-product";
import type { ProductImportRow } from "@/lib/utils/product-import-export";
import type { ProductIndexEntry } from "./types";

export interface IdentityKey {
  nameKey: string;
  categoryKey: string | null;
  strengthKey: string | null;
  barcode: string | null;
  nearKey: string;
}

export type MatchResult =
  | { kind: "new" }
  | { kind: "match"; id: string }
  | { kind: "conflict"; reason: string; candidateIds: string[] };

export function computeNearKey(name: string): string {
  return normalise(name)
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/(\d)\s+(?=[a-z])/g, "$1")
    .trim()
    .replace(/\s+/g, " ");
}

export function buildIdentityKey(
  row: Pick<ProductImportRow, "name" | "category" | "strength" | "barcode">,
): IdentityKey {
  const nameKey = normalise(row.name);
  const categoryKey = normalise(row.category) || null;
  const strengthKey = normalise(row.strength) || null;
  const barcode = row.barcode?.trim() || null;
  return {
    nameKey,
    categoryKey,
    strengthKey,
    barcode,
    nearKey: computeNearKey(row.name),
  };
}

function isCompatible(a: string | null, b: string | null): boolean {
  return a === null || b === null || a === b;
}

function findNameCandidates(
  key: IdentityKey,
  index: readonly ProductIndexEntry[],
): ProductIndexEntry[] {
  return index.filter(
    (entry) =>
      entry.nameKey === key.nameKey &&
      isCompatible(key.categoryKey, entry.categoryKey) &&
      isCompatible(key.strengthKey, entry.strengthKey),
  );
}

function narrowCandidates(
  key: IdentityKey,
  candidates: readonly ProductIndexEntry[],
): ProductIndexEntry[] {
  if (candidates.length <= 1) return [...candidates];
  const narrowed = candidates.filter(
    (entry) =>
      (key.categoryKey === null || entry.categoryKey === key.categoryKey) &&
      (key.strengthKey === null || entry.strengthKey === key.strengthKey),
  );
  return narrowed.length === 1 ? narrowed : [...candidates];
}

export function matchProduct(
  key: IdentityKey,
  index: readonly ProductIndexEntry[],
): MatchResult {
  const nameCandidates = narrowCandidates(key, findNameCandidates(key, index));

  if (key.barcode !== null) {
    const barcodeMatches = index.filter((entry) => entry.barcode === key.barcode);
    if (barcodeMatches.length > 1) {
      return {
        kind: "conflict",
        reason: "barcode used by several products",
        candidateIds: barcodeMatches.map((e) => e.id),
      };
    }
    if (barcodeMatches.length === 1) {
      const barcodeTarget = barcodeMatches[0];
      if (
        nameCandidates.length === 1 &&
        nameCandidates[0].id !== barcodeTarget.id
      ) {
        return {
          kind: "conflict",
          reason: `barcode belongs to ${barcodeTarget.name}, name matches ${nameCandidates[0].name}`,
          candidateIds: [barcodeTarget.id, nameCandidates[0].id],
        };
      }
      return { kind: "match", id: barcodeTarget.id };
    }
  }

  if (nameCandidates.length === 0) return { kind: "new" };

  if (nameCandidates.length === 1) {
    const target = nameCandidates[0];
    if (target.barcode && key.barcode && target.barcode !== key.barcode) {
      return {
        kind: "conflict",
        reason: "barcode differs",
        candidateIds: [target.id],
      };
    }
    return { kind: "match", id: target.id };
  }

  return {
    kind: "conflict",
    reason: `ambiguous: ${nameCandidates.length} products named ${key.nameKey}`,
    candidateIds: nameCandidates.map((e) => e.id),
  };
}

export function findNearSuggestion(
  key: IdentityKey,
  index: readonly ProductIndexEntry[],
): { id: string; name: string } | null {
  if (!key.nearKey) return null;
  const match = index.find(
    (entry) => entry.source === "existing" && entry.nearKey === key.nearKey,
  );
  return match ? { id: match.id, name: match.name } : null;
}

export { normalise };
