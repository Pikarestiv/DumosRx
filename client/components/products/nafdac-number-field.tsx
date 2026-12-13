"use client";

import { useState } from "react";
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
}

export function applyNafdacMatchToEmptyFields(
  formData: Product,
  match: NafdacCatalogItem,
  onInputChange: (field: keyof Product, value: string | number | boolean | null) => void,
) {
  if (!formData.name.trim() && match.product_name) {
    onInputChange("name", match.product_name);
  }
  if (!formData.genericName.trim() && match.active_ingredients) {
    onInputChange("genericName", match.active_ingredients);
  }
  if (!formData.strength.trim() && match.strength) {
    onInputChange("strength", match.strength);
  }
  if (!formData.dosageForm.trim() && match.dosage_form) {
    onInputChange("dosageForm", match.dosage_form);
  }
  const maker = match.manufacturer_name || match.applicant_name;
  if (!formData.manufacturer.trim() && maker) {
    onInputChange("manufacturer", maker);
  }
  if (match.registration_number && formData.nafdacNumber.trim() !== match.registration_number) {
    onInputChange("nafdacNumber", match.registration_number);
  }
}

export function NafdacNumberField({ formData, onInputChange, label }: NafdacNumberFieldProps) {
  const { normalized, matches, hasCatalog } = useNafdacNrnLookup(formData.nafdacNumber);
  const [pickerKey, setPickerKey] = useState<string | null>(null);
  const showPicker = matches.length > 1 && pickerKey === normalized;

  const exactMatches = matches.filter((m) => m.normalized_nrn === normalized);
  const primary = exactMatches[0] ?? matches[0];

  return (
    <div className="space-y-1.5">
      <FieldLabel
        htmlFor="nafdacNumber"
        hint="The registration number the regulator prints on the pack (hyphens optional, e.g. A41234)."
      >
        {label}
      </FieldLabel>
      <div className="flex gap-2">
        <Input
          id="nafdacNumber"
          value={formData.nafdacNumber}
          onChange={(e) => onInputChange("nafdacNumber", e.target.value)}
          placeholder="e.g. 04-1234 or A41234"
        />
        {matches.length === 1 && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="shrink-0 gap-1 text-xs"
            onClick={() => applyNafdacMatchToEmptyFields(formData, matches[0], onInputChange)}
          >
            <Sparkles className="size-3.5" aria-hidden="true" />
            Fill details
          </Button>
        )}
        {matches.length > 1 && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="shrink-0 gap-1 text-xs"
            onClick={() => setPickerKey((prev) => (prev === normalized ? null : normalized))}
          >
            <Sparkles className="size-3.5" aria-hidden="true" />
            {`Choose match (${matches.length})`}
          </Button>
        )}
      </div>

      {normalized.length >= 4 && primary && (
        <p
          role="status"
          className={`flex items-center gap-1.5 text-xs ${
            primary.status === "Active"
              ? "text-emerald-700 dark:text-emerald-400"
              : "text-amber-700 dark:text-amber-400"
          }`}
        >
          {primary.status === "Active" ? (
            <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
          )}
          <span>
            {primary.status === "Active"
              ? `Active in NAFDAC Greenbook (${primary.product_name})`
              : `${primary.status || "Listed"} in NAFDAC Greenbook (${primary.product_name})`}
          </span>
        </p>
      )}

      {normalized.length >= 4 && !primary && hasCatalog && (
        <p role="status" className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <HelpCircle className="size-3.5 shrink-0" aria-hidden="true" />
          <span>Not found in Greenbook snapshot (you can still save).</span>
        </p>
      )}

      {showPicker && matches.length > 1 && (
        <div className="rounded-lg border border-border bg-background p-1.5 space-y-1">
          {matches.map((match) => (
            <button
              key={match.greenbook_product_id}
              type="button"
              className="w-full text-left rounded-md px-2.5 py-1.5 text-xs hover:bg-accent transition-colors"
              onClick={() => {
                applyNafdacMatchToEmptyFields(formData, match, onInputChange);
                setPickerKey(null);
              }}
            >
              <span className="font-medium">{match.product_name}</span>
              <span className="text-muted-foreground">
                {[match.strength, match.dosage_form, match.pack_size, match.status]
                  .filter(Boolean)
                  .join(" · ")
                  ? ` — ${[match.strength, match.dosage_form, match.pack_size, match.status].filter(Boolean).join(" · ")}`
                  : ""}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
