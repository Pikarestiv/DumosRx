"use client";

import { CheckCircle2, AlertTriangle, HelpCircle } from "lucide-react";
import { ProductCombobox, type SelectedProduct } from "@/components/ui/product-combobox";
import { FieldLabel } from "@/components/products/field-label";
import { useNafdacNrnLookup } from "@/lib/hooks/use-nafdac-lookup";
import type { Product } from "./types";

interface NafdacNumberFieldProps {
  formData: Product;
  onInputChange: (field: keyof Product, value: string | number | boolean | null) => void;
  onPick: (option: SelectedProduct) => void;
  label: string;
  isPharmacy?: boolean;
}

export function NafdacNumberField({ formData, onInputChange, onPick, label, isPharmacy = true }: NafdacNumberFieldProps) {
  const { normalized, matches, hasCatalog } = useNafdacNrnLookup(formData.nafdacNumber, isPharmacy);
  const exactMatches = matches.filter((m) => m.normalized_nrn === normalized);
  const exactPrimary =
    exactMatches.find((m) => m.greenbook_product_id === formData.greenbookProductId) ?? exactMatches[0] ?? null;

  return (
    <div className="space-y-1.5">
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
      <ProductCombobox
        id="nafdacNumber"
        value={formData.nafdacNumber}
        nrnOnly
        suggestOnEmpty={false}
        showCreateNewOption={false}
        showGlobalSuggestions={isPharmacy}
        onChange={(option) =>
          option.source === "new" ? onInputChange("nafdacNumber", option.name) : onPick(option)
        }
        placeholder={isPharmacy ? "e.g. 04-1234 or A41234" : "e.g. Registration number"}
      />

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

      {isPharmacy && normalized.length >= 4 && matches.length === 0 && hasCatalog && (
        <p role="status" className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <HelpCircle className="size-3.5 shrink-0" aria-hidden="true" />
          <span>Not found in Greenbook snapshot (you can still save).</span>
        </p>
      )}
    </div>
  );
}
