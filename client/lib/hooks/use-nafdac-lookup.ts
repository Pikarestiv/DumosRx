import { useEffect, useState } from "react";
import {
  hasNafdacCatalogData,
  lookupNafdacByNrn,
  normalizeNrn,
  searchNafdacCatalog,
  type NafdacCatalogItem,
} from "@/lib/db/queries/nafdac-catalog";
import type { SelectedProduct } from "@/components/ui/product-combobox";

export const NAFDAC_SEARCH_DEBOUNCE_MS = 150;

export function useNafdacNrnLookup(rawNrn: string, enabled = true) {
  const normalized = normalizeNrn(rawNrn);
  const canLookup = enabled && normalized.length >= 4 && /\d/.test(normalized);
  const [state, setState] = useState<{
    key: string;
    matches: NafdacCatalogItem[];
    hasCatalog: boolean;
  }>({ key: "", matches: [], hasCatalog: false });

  useEffect(() => {
    if (!canLookup) return;
    let cancelled = false;
    void Promise.all([
      lookupNafdacByNrn(rawNrn, 8).catch(() => [] as NafdacCatalogItem[]),
      hasNafdacCatalogData().catch(() => false),
    ]).then(([matches, hasCatalog]) => {
      if (!cancelled) setState({ key: normalized, matches, hasCatalog });
    });
    return () => {
      cancelled = true;
    };
  }, [rawNrn, normalized, canLookup]);

  const ready = canLookup && state.key === normalized;
  return {
    normalized,
    matches: ready ? state.matches : [],
    hasCatalog: ready ? state.hasCatalog : false,
  };
}

export function useNafdacComboboxMatches(
  open: boolean,
  isPharmacy: boolean,
  showGlobalSuggestions: boolean,
  deferredValue: string,
): SelectedProduct[] {
  const trimmed = deferredValue.trim();
  const active = open && isPharmacy && showGlobalSuggestions && trimmed.length >= 3;
  const [state, setState] = useState<{ key: string; items: SelectedProduct[] }>({
    key: "",
    items: [],
  });

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    const timer = setTimeout(() => void searchNafdacCatalog(trimmed, 12)
      .then((rows) => {
        if (cancelled) return;
        setState({
          key: trimmed,
          items: rows.map((r) => ({
            name: r.product_name,
            source: "global" as const,
            generic_name: r.active_ingredients ?? undefined,
            manufacturer: r.manufacturer_name || r.applicant_name || undefined,
            strength: r.strength ?? undefined,
            dosageForm: r.dosage_form ?? undefined,
            nafdacNumber: r.registration_number,
            greenbookProductId: r.greenbook_product_id,
          })),
        });
      })
      .catch(() => {
        if (!cancelled) setState({ key: trimmed, items: [] });
      }), NAFDAC_SEARCH_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [active, trimmed]);

  return active && state.key === trimmed ? state.items : [];
}
