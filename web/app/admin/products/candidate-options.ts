import type { CatalogPossibleMatchRow } from "@/lib/types/admin-catalog";

export interface CandidateOption {
  variantId: string;
  label: string;
}

export const candidateOptions = (row: CatalogPossibleMatchRow): CandidateOption[] =>
  row.candidates.map((candidate) => ({
    variantId: candidate.variant_id,
    label: `${candidate.family_name ?? "Unnamed family"} · ${candidate.pack_size ?? "no pack size"}`,
  }));
