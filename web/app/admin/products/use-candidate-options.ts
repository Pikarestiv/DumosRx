import { useAdminCatalogDetails } from "@/lib/hooks/use-admin-catalog";
import type { CatalogObservationRow } from "@/lib/types/admin-catalog";

export interface CandidateOption {
  variantId: string;
  label: string;
}

const MAX_CANDIDATE_FAMILIES = 3;

export function useCandidateOptions(row: CatalogObservationRow): CandidateOption[] {
  const details = useAdminCatalogDetails(row.candidate_family_ids.slice(0, MAX_CANDIDATE_FAMILIES));
  const labels = new Map<string, string>();
  for (const { data } of details) {
    if (!data) continue;
    const family = data.fields.brand?.value ?? "Unnamed family";
    for (const variant of data.variants) {
      labels.set(variant.id, `${family} · ${variant.pack_size ?? "no pack size"}`);
    }
  }
  return row.candidate_variant_ids.map((variantId) => ({
    variantId,
    label: labels.get(variantId) ?? "Candidate variant",
  }));
}
