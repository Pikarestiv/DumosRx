import type { CatalogTarget } from "@/lib/types/admin-catalog";

export const FAMILY_EDIT_FIELDS = ["brand", "generic_name", "strength", "dosage_form", "category", "manufacturer"] as const;
export const VARIANT_EDIT_FIELDS = ["pack_size", "barcode", "nafdac_number"] as const;

export const CATALOG_FIELD_LABELS = new Map<string, string>([
  ["brand", "Name"],
  ["generic_name", "Ingredient"],
  ["strength", "Strength"],
  ["dosage_form", "Form"],
  ["category", "Category"],
  ["manufacturer", "Maker"],
  ["pack_size", "Pack size"],
  ["barcode", "Barcode"],
  ["nafdac_number", "NAFDAC number"],
]);

export const DOSAGE_FORMS = [
  "Tablet", "Capsule", "Syrup", "Suspension", "Injection", "Cream", "Ointment", "Gel", "Drops", "Inhaler", "Suppository", "Powder", "Lotion", "Solution",
] as const;

export const CATEGORIES = [
  "Analgesics", "Antibiotics", "Antimalarials", "Antihypertensives", "Antidiabetics", "Antihistamines", "Vitamins and supplements", "Gastrointestinal", "Respiratory", "Dermatological", "Contraceptives",
] as const;

export const CHOICE_FIELD_OPTIONS = new Map<string, readonly string[]>([
  ["dosage_form", DOSAGE_FORMS],
  ["category", CATEGORIES],
]);

export const fieldsForTarget = (target: CatalogTarget): readonly string[] =>
  target === "families" ? FAMILY_EDIT_FIELDS : VARIANT_EDIT_FIELDS;

export const isOwnerField = (target: CatalogTarget, field: string) => fieldsForTarget(target).includes(field);

export const fieldLabel = (field: string) => CATALOG_FIELD_LABELS.get(field) ?? field.replace(/_/g, " ");

export const UNCATEGORISED = "Uncategorised";

export const initialFieldValue = (field: string, value: string | null | undefined) =>
  field === "category" && value === UNCATEGORISED ? "" : (value ?? "");

export function choiceOptions(field: string, current: string): readonly string[] {
  const options = CHOICE_FIELD_OPTIONS.get(field);
  if (!options) return [];
  return current && !options.includes(current) ? [current, ...options] : options;
}

export function catalogEditError(field: string, value: string, initial: string): string | null {
  const trimmed = value.trim();
  if (trimmed === "" && initial !== "") return `${fieldLabel(field)} can't be empty.`;
  if (field === "category" && trimmed === UNCATEGORISED) return "Choose a real category.";
  return null;
}
