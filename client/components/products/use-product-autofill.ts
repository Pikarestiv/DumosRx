import { useEffect, useRef, useState } from "react";
import { applyEntries, planAutofill, type AutofillCandidate, type AutofillEntry, type AutofillField } from "./product-autofill";
import type { Product } from "./types";

export const AUTOFILL_FLASH_MS = 1500;
const DETAILS_FIELDS = new Set<AutofillField>(["genericName", "strength", "dosageForm", "manufacturer", "barcode", "nafdacNumber"]);

export interface AutofillSummary {
  title: string;
  details: string[];
  patch: AutofillEntry[];
  previous: AutofillEntry[];
  detailsFilled: number;
}

interface FillMeta {
  title: string;
  details?: string[];
  queryField?: AutofillField;
}

function useFlash() {
  const timers = useRef(new Map<HTMLElement, ReturnType<typeof setTimeout>>());

  useEffect(() => {
    const active = timers.current;
    return () => {
      for (const [el, timer] of active) {
        clearTimeout(timer);
        el.classList.remove("autofill-flash");
      }
      active.clear();
    };
  }, []);

  return (fields: AutofillField[]) => {
    for (const field of fields) {
      const el = document.getElementById(field);
      if (!el) continue;
      clearTimeout(timers.current.get(el));
      el.classList.remove("autofill-flash");
      void el.offsetWidth;
      el.classList.add("autofill-flash");
      timers.current.set(
        el,
        setTimeout(() => {
          timers.current.delete(el);
          el.classList.remove("autofill-flash");
        }, AUTOFILL_FLASH_MS),
      );
    }
  };
}

export function useProductAutofill(
  formData: Product,
  onInputChange: (field: keyof Product, value: string | number | boolean | null) => void,
  isPharmacy: boolean,
) {
  const [summary, setSummary] = useState<AutofillSummary | null>(null);
  const flash = useFlash();
  const formRef = useRef(formData);
  useEffect(() => {
    formRef.current = formData;
  }, [formData]);

  const commit = (patch: AutofillEntry[], previous: AutofillEntry[], meta: FillMeta) => {
    applyEntries(patch, onInputChange);
    const shown = patch.map(([field]) => field).filter((f) => f !== "greenbookProductId");
    formRef.current = patch.reduce((acc, [field, value]) => ({ ...acc, [field]: value }), formRef.current);
    flash(shown.filter((f) => f !== meta.queryField));
    setSummary({
      title: meta.title,
      details: meta.details ?? [],
      patch,
      previous,
      detailsFilled: shown.filter((f) => DETAILS_FIELDS.has(f)).length,
    });
  };

  const fill = (candidate: AutofillCandidate, meta: FillMeta) => {
    const { patch, previous } = planAutofill(formRef.current, candidate, { isPharmacy, queryField: meta.queryField });
    if (!patch.some(([field]) => field !== meta.queryField && field !== "greenbookProductId")) {
      applyEntries(patch, onInputChange);
      return false;
    }
    commit(patch, previous, meta);
    return true;
  };

  const replace = (patch: AutofillEntry[], meta: FillMeta) => {
    const current = formRef.current;
    commit(patch, patch.map(([field]) => [field, current[field] ?? null]), meta);
  };

  const live = summary && summary.patch.every(([field, value]) => (formData[field] ?? null) === value) ? summary : null;

  const undo = () => {
    if (!live) return;
    applyEntries(live.previous, onInputChange);
    setSummary(null);
  };

  return { fill, replace, undo, summary: live, formRef };
}
