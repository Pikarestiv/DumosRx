import type { CatalogDecisionInput, CatalogObservationRow } from "@/lib/types/admin-catalog";

export type MatchDecisionKind = "same" | "different" | "ignore";

export function buildMatchDecision(kind: MatchDecisionKind, row: CatalogObservationRow, variantId: string | null): CatalogDecisionInput {
  const observation = { store_id: row.store_id, store_product_id: row.store_product_id };
  if (kind === "ignore") return { type: "ignore", observation };
  if (!variantId) throw new Error(`A ${kind} decision needs a variant`);
  if (kind === "same") return { type: "same", observation, variant_id: variantId };
  return { type: "different", a: { observation }, b: { variant_id: variantId } };
}
