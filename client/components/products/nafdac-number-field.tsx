"use client";

import { useId, useState } from "react";
import { CheckCircle2, AlertTriangle, HelpCircle, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FieldLabel } from "@/components/products/field-label";
import type { NafdacCatalogItem } from "@/lib/db/queries/nafdac-catalog";
import { useNafdacNrnLookup } from "@/lib/hooks/use-nafdac-lookup";
import type { Product } from "./types";

interface NafdacNumberFieldProps {
  formData: Product;
  onInputChange: (field: keyof Product, value: string | number | boolean | null) => void;
  label: string;
  isPharmacy?: boolean;
}

export function canApplyNafdacMatch(
  formData: Product,
  match: NafdacCatalogItem,
  isPharmacy = true,
): boolean {
  if (!formData.name.trim() && match.product_name) return true;
  if (isPharmacy && !formData.genericName.trim() && match.active_ingredients) return true;
  if (!formData.strength.trim() && match.strength) return true;
  if (isPharmacy && !formData.dosageForm.trim() && match.dosage_form) return true;
  const maker = match.manufacturer_name || match.applicant_name;
  if (!formData.manufacturer.trim() && maker) return true;
  if (match.registration_number && formData.nafdacNumber.trim() !== match.registration_number) {
    return true;
  }
  if (formData.greenbookProductId !== match.greenbook_product_id) return true;
  return false;
}

export function applyNafdacMatchToEmptyFields(
  formData: Product,
  match: NafdacCatalogItem,
  onInputChange: (field: keyof Product, value: string | number | boolean | null) => void,
  isPharmacy = true,
) {
  if (!formData.name.trim() && match.product_name) {
    onInputChange("name", match.product_name);
  }
  if (isPharmacy && !formData.genericName.trim() && match.active_ingredients) {
    onInputChange("genericName", match.active_ingredients);
  }
  if (!formData.strength.trim() && match.strength) {
    onInputChange("strength", match.strength);
  }
  if (isPharmacy && !formData.dosageForm.trim() && match.dosage_form) {
    onInputChange("dosageForm", match.dosage_form);
  }
  const maker = match.manufacturer_name || match.applicant_name;
  if (!formData.manufacturer.trim() && maker) {
    onInputChange("manufacturer", maker);
  }
  if (match.registration_number && formData.nafdacNumber.trim() !== match.registration_number) {
    onInputChange("nafdacNumber", match.registration_number);
  }
  onInputChange("greenbookProductId", match.greenbook_product_id);
}

export function NafdacNumberField({
  formData,
  onInputChange,
  label,
  isPharmacy = true,
}: NafdacNumberFieldProps) {
  const { normalized, matches, hasCatalog } = useNafdacNrnLookup(
    formData.nafdacNumber,
    isPharmacy,
  );
  const [pickerKey, setPickerKey] = useState<string | null>(null);
  const pickerId = useId();
  const showPicker = isPharmacy && matches.length > 1 && pickerKey === normalized;

  const exactMatches = matches.filter((m) => m.normalized_nrn === normalized);
  const exactPrimary =
    exactMatches.find((m) => m.greenbook_product_id === formData.greenbookProductId) ??
    exactMatches[0] ??
    null;

  const showSingleFillButton =
    isPharmacy &&
    matches.length === 1 &&
    canApplyNafdacMatch(formData, matches[0], isPharmacy);

  return (
    <div
      className="space-y-1.5"
      onKeyDown={(e) => {
        if (e.key === "Escape" && showPicker) {
          e.preventDefault();
          e.stopPropagation();
          setPickerKey(null);
        }
      }}
    >
      <FieldLabel
        htmlFor="nafdacNumber"
        hint={
          isPharmacy
            ? "The registration number the regulator prints on the pack (hyphens optional, e.g. A41234)."
            : "Optional regulator or product registration number printed on the pack."
        }
      >
        {label}
      </FieldLabel>
      <div className="flex gap-2">
        <Input
          id="nafdacNumber"
          value={formData.nafdacNumber}
          onChange={(e) => onInputChange("nafdacNumber", e.target.value)}
          placeholder={isPharmacy ? "e.g. 04-1234 or A41234" : "e.g. Registration number"}
        />
        {showSingleFillButton && (
          <Button
            type="button"
            variant="secondary"
            size="field"
            className="shrink-0 gap-1.5 text-xs"
            onClick={() =>
              applyNafdacMatchToEmptyFields(formData, matches[0], onInputChange, isPharmacy)
            }
          >
            <Sparkles className="size-3.5" aria-hidden="true" />
            Fill details
          </Button>
        )}
        {isPharmacy && matches.length > 1 && (
          <Button
            type="button"
            variant="secondary"
            size="field"
            aria-expanded={showPicker}
            aria-controls={showPicker ? pickerId : undefined}
            className="shrink-0 gap-1.5 text-xs"
            onClick={() => setPickerKey((prev) => (prev === normalized ? null : normalized))}
          >
            <Sparkles className="size-3.5" aria-hidden="true" />
            {`Choose match (${matches.length})`}
          </Button>
        )}
      </div>

      {isPharmacy && normalized.length >= 4 && exactPrimary && (
        <p
          role="status"
          className={`flex items-center gap-1.5 text-xs ${
            exactPrimary.status === "Active"
              ? "text-emerald-700 dark:text-emerald-400"
              : "text-amber-700 dark:text-amber-400"
          }`}
        >
          {exactPrimary.status === "Active" ? (
            <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
          )}
          <span>
            {exactPrimary.status === "Active"
              ? `Active in NAFDAC Greenbook (${exactPrimary.product_name})`
              : `${exactPrimary.status || "Listed"} in NAFDAC Greenbook (${exactPrimary.product_name})`}
          </span>
        </p>
      )}

      {isPharmacy && normalized.length >= 4 && !exactPrimary && matches.length > 0 && (
        <p role="status" className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Sparkles className="size-3.5 shrink-0" aria-hidden="true" />
          <span>
            {`${matches.length} Greenbook match${matches.length === 1 ? "" : "es"} starting with ${normalized} — select to fill full registration number.`}
          </span>
        </p>
      )}

      {isPharmacy && normalized.length >= 4 && matches.length === 0 && hasCatalog && (
        <p role="status" className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <HelpCircle className="size-3.5 shrink-0" aria-hidden="true" />
          <span>Not found in Greenbook snapshot (you can still save).</span>
        </p>
      )}

      {showPicker && (
        <div
          id={pickerId}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1.5 space-y-1 shadow-sm"
        >
          {matches.map((match) => {
            const details = [
              match.registration_number,
              match.strength,
              match.dosage_form,
              match.pack_size,
            ]
              .filter(Boolean)
              .join(" · ");
            return (
              <button
                key={match.greenbook_product_id}
                type="button"
                className="w-full text-left rounded-lg px-2.5 py-2 text-xs text-foreground hover:bg-slate-100 dark:hover:bg-slate-800 focus-visible:bg-slate-100 dark:focus-visible:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-colors cursor-pointer"
                onClick={() => {
                  applyNafdacMatchToEmptyFields(formData, match, onInputChange, isPharmacy);
                  setPickerKey(null);
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-foreground">{match.product_name}</span>
                  {match.status && (
                    <span
                      className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                        match.status === "Active"
                          ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                          : "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                      }`}
                    >
                      {match.status}
                    </span>
                  )}
                </div>
                {details && <p className="mt-0.5 text-muted-foreground">{details}</p>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
