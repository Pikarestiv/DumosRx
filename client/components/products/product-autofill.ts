import { normalizeNrn } from "@/lib/db/queries/nafdac-catalog";
import type { Product } from "./types";

export interface AutofillCandidate {
  name?: string;
  genericName?: string;
  strength?: string;
  dosageForm?: string;
  manufacturer?: string;
  category?: string;
  barcode?: string;
  nafdacNumber?: string;
  greenbookProductId?: number | null;
}

type TextField = "name" | "genericName" | "strength" | "dosageForm" | "manufacturer" | "category" | "barcode" | "nafdacNumber";
export type AutofillField = TextField | "greenbookProductId";
export type AutofillEntry = [AutofillField, string | number | null];

const TEXT_FIELDS: TextField[] = ["name", "genericName", "strength", "dosageForm", "manufacturer", "category", "barcode", "nafdacNumber"];
const PHARMACY_ONLY = new Set<AutofillField>(["genericName", "dosageForm"]);

interface PlanOptions {
  isPharmacy: boolean;
  queryField?: AutofillField;
}

export function planAutofill(form: Product, candidate: AutofillCandidate, { isPharmacy, queryField }: PlanOptions) {
  const patch: AutofillEntry[] = [];
  for (const field of TEXT_FIELDS) {
    if (!isPharmacy && PHARMACY_ONLY.has(field)) continue;
    const value = candidate[field]?.trim();
    const current = form[field] ?? "";
    if (!value || current === value) continue;
    if (current.trim() && field !== queryField) continue;
    patch.push([field, value]);
  }

  const nrnAfter = patch.find(([field]) => field === "nafdacNumber")?.[1] ?? form.nafdacNumber;
  const nrnChanged = patch.some(([field]) => field === "nafdacNumber");
  const candidateNrn = normalizeNrn(candidate.nafdacNumber);
  const linksGreenbook =
    candidate.greenbookProductId != null &&
    candidateNrn !== "" &&
    typeof nrnAfter === "string" &&
    normalizeNrn(nrnAfter) === candidateNrn &&
    (nrnChanged || form.greenbookProductId !== candidate.greenbookProductId);
  if (linksGreenbook) patch.push(["greenbookProductId", candidate.greenbookProductId ?? null]);

  const previous: AutofillEntry[] = patch.map(([field]) => [field, form[field] ?? null]);
  return { patch, previous };
}

export function applyEntries(
  entries: AutofillEntry[],
  onInputChange: (field: keyof Product, value: string | number | boolean | null) => void,
) {
  for (const [field, value] of entries) onInputChange(field, value);
}
