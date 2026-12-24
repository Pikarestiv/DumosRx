"use client";

import { useEffect, useState } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { checkIsSuperAdmin, useAdminAuthStore } from "@/lib/store/use-admin-auth-store";
import { useAdminCatalogPossibleMatches } from "@/lib/hooks/use-admin-catalog";
import type { CatalogPageSize, CatalogPossibleMatchRow } from "@/lib/types/admin-catalog";
import { BulkSelectionBar } from "./bulk-selection-bar";
import { CatalogPagination } from "./catalog-pagination";
import { DifferenceNotes } from "./difference-notes";
import { DecisionActions } from "./decision-actions";
import { candidateOptions } from "./candidate-options";
import { CandidateList } from "./candidate-list";
import { StorePrice } from "./price-cells";

const identityLine = (row: CatalogPossibleMatchRow) =>
  [
    row.strength && `Strength ${row.strength}`,
    row.dosage_form && `Form ${row.dosage_form}`,
    row.pack_size && `Pack ${row.pack_size}`,
    row.barcode && `Barcode ${row.barcode}`,
  ]
    .filter(Boolean)
    .join(" · ");

interface MatchRowProps {
  row: CatalogPossibleMatchRow;
  selectable: boolean;
  selected: boolean;
  onToggle: () => void;
}

function MatchRow({ row, selectable, selected, onToggle }: MatchRowProps) {
  const options = candidateOptions(row);
  return (
    <li className="flex items-start gap-3 p-4">
      {selectable && <Checkbox className="mt-1" aria-label={`Select ${row.name ?? "Unnamed product"}`} checked={selected} onCheckedChange={onToggle} />}
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-bold text-slate-900 dark:text-white">{row.name ?? "Unnamed product"}</p>
          <Badge variant="outline" className={row.confidence === "conflict" ? "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-300" : ""}>
            {row.confidence === "conflict" ? "Conflict" : row.confidence === "possible" ? "Possible match" : "Unmatched"}
          </Badge>
          <span className="text-xs text-slate-500 dark:text-slate-400">{row.store_name ?? "Unknown store"}</span>
          <StorePrice value={row.selling_price} currency={row.currency} />
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">{identityLine(row)}</p>
        {options.length > 0 && <CandidateList options={options} />}
        <DifferenceNotes differing={row.differing_fields} missing={row.missing_fields} />
        <DecisionActions row={row} options={options} />
      </div>
    </li>
  );
}

interface PossibleMatchesProps {
  page: number;
  onPage: (page: number) => void;
  perPage: CatalogPageSize;
  onPerPage: (perPage: CatalogPageSize) => void;
}

export function PossibleMatches({ page, onPage, perPage, onPerPage }: PossibleMatchesProps) {
  const query = useAdminCatalogPossibleMatches(page, perPage);
  const canManage = checkIsSuperAdmin(useAdminAuthStore((state) => state.user?.role));
  const scope = `${page}:${perPage}`;
  const [selection, setSelection] = useState<{ scope: string; ids: ReadonlySet<string> }>({ scope, ids: new Set() });
  const rows = query.data?.matches.data ?? [];
  const matches = query.data?.matches;
  const stale = Boolean(matches) && !query.isPlaceholderData && page > Math.max(1, matches?.last_page ?? 1);

  const chosen = rows.filter((row) => selection.scope === scope && selection.ids.has(row.observation_id));
  const select = (ids: string[]) => setSelection({ scope, ids: new Set(ids) });
  const toggle = (id: string) => select(chosen.some((row) => row.observation_id === id) ? chosen.filter((row) => row.observation_id !== id).map((row) => row.observation_id) : [...chosen.map((row) => row.observation_id), id]);
  const allChosen = rows.length > 0 && chosen.length === rows.length;

  useEffect(() => {
    if (stale && matches) onPage(Math.max(1, matches.last_page));
  }, [stale, matches, onPage]);

  return (
    <div className="overflow-clip rounded-3xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
      {query.isLoading ? (
        <Skeleton className="m-4 h-24 bg-slate-200/60 dark:bg-slate-800/60" />
      ) : query.isError ? (
        <p role="alert" className="p-12 text-center font-bold text-amber-700 dark:text-amber-300">
          Possible matches could not be loaded. Try again.
        </p>
      ) : (matches?.total ?? 0) === 0 ? (
        <p className="p-12 text-center font-bold text-slate-900 dark:text-white">Nothing to review</p>
      ) : rows.length === 0 ? null : (
        <>
          {canManage && (
            <>
              <BulkSelectionBar items={chosen.map(({ store_id, store_product_id }) => ({ store_id, store_product_id }))} onClear={() => select([])} />
              <label className="flex items-center gap-3 border-b border-slate-100 px-4 py-2 text-xs font-bold uppercase tracking-widest text-slate-500 dark:border-slate-800">
                <Checkbox aria-label="Select page" checked={allChosen ? true : chosen.length > 0 ? "indeterminate" : false} onCheckedChange={() => select(allChosen ? [] : rows.map((row) => row.observation_id))} />
                Select page
              </label>
            </>
          )}
          <ul className="divide-y divide-slate-100 dark:divide-slate-800" aria-label="Possible matches">
            {rows.map((row) => (
              <MatchRow key={row.observation_id} row={row} selectable={canManage} selected={chosen.includes(row)} onToggle={() => toggle(row.observation_id)} />
            ))}
          </ul>
        </>
      )}
      {query.data && query.data.matches.total > 0 && !stale && (
        <CatalogPagination page={query.data.matches.current_page} lastPage={query.data.matches.last_page} total={query.data.matches.total} perPage={perPage} noun="products" onPage={onPage} onPerPage={onPerPage} />
      )}
    </div>
  );
}
