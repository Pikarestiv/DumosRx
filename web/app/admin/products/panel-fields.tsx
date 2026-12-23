import { CATALOG_FIELD_LABELS, FAMILY_EDIT_FIELDS } from "@/lib/catalog-edit";
import type { CatalogFamilyDetail } from "@/lib/types/admin-catalog";
import { ProvenanceChip } from "./provenance-chip";

const PANEL_FIELDS = ["generic_name", "strength", "dosage_form", "manufacturer", "category"] as const;

export function PanelFields({ fields }: { fields: CatalogFamilyDetail["fields"] }) {
  return (
    <dl className="grid gap-4 sm:grid-cols-2">
      {PANEL_FIELDS.filter((field) => FAMILY_EDIT_FIELDS.includes(field)).map((field) => {
        const state = fields[field];
        const conflicting = state?.state === "unresolved";
        return (
          <div key={field} className="rounded-2xl border border-slate-200 p-3 dark:border-slate-800">
            <dt className="text-xs font-bold uppercase tracking-widest text-slate-500">{CATALOG_FIELD_LABELS.get(field)}</dt>
            <dd className="mt-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-slate-900 dark:text-white">
                  {conflicting ? "Needs a decision" : (state?.value ?? "Not set")}
                </span>
                <ProvenanceChip source={state?.source ?? null} conflicting={conflicting} />
              </div>
              {conflicting && (
                <ul className="space-y-1" aria-label={`Competing values for ${CATALOG_FIELD_LABELS.get(field)}`}>
                  {state.values.map((candidate) => (
                    <li key={`${candidate.source}-${candidate.value}`} className="flex flex-wrap items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
                      <span>{candidate.value}</span>
                      <ProvenanceChip source={candidate.source} />
                      <span className="text-xs text-slate-500">{candidate.stores} stores</span>
                    </li>
                  ))}
                </ul>
              )}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
