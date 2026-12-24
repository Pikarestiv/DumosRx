"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { useAdminCatalogPossibleMatches } from "@/lib/hooks/use-admin-catalog";
import { fieldLabel } from "@/lib/catalog-edit";
import type { CatalogPageSize, CatalogPossibleMatchRow } from "@/lib/types/admin-catalog";
import { CatalogPagination } from "./catalog-pagination";
import { DecisionActions } from "./decision-actions";
import { candidateOptions } from "./candidate-options";

export const shortStoreId = (storeId: string) => `${storeId.slice(0, 8)}…`;

const identityLine = (row: CatalogPossibleMatchRow) =>
  [row.strength, row.dosage_form, row.pack_size, row.barcode].filter(Boolean).join(" · ");

function MatchRow({ row }: { row: CatalogPossibleMatchRow }) {
  const options = candidateOptions(row);
  const differing = row.differing_fields.map((field) => fieldLabel(field).toLowerCase()).join(", ");
  return (
    <li className="space-y-2 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-bold text-slate-900 dark:text-white">{row.name ?? "Unnamed product"}</p>
        <Badge variant="outline" className={row.confidence === "conflict" ? "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-300" : ""}>
          {row.confidence === "conflict" ? "Conflict" : row.confidence === "possible" ? "Possible match" : "Unmatched"}
        </Badge>
        <span className="text-xs text-slate-500 dark:text-slate-400">Store {shortStoreId(row.store_id)}</span>
      </div>
      <p className="text-xs text-slate-500 dark:text-slate-400">{identityLine(row)}</p>
      {options.length > 0 && (
        <p className="text-sm text-slate-700 dark:text-slate-300">
          May belong to: {options.map((option) => option.label).join(" or ")}
        </p>
      )}
      {differing && <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">Different: {differing}</p>}
      <DecisionActions row={row} options={options} />
    </li>
  );
}

interface PossibleMatchesProps {
  perPage: CatalogPageSize;
  onPerPage: (perPage: CatalogPageSize) => void;
}

export function PossibleMatches({ perPage, onPerPage }: PossibleMatchesProps) {
  const [page, setPage] = useState(1);
  const query = useAdminCatalogPossibleMatches(page, perPage);
  const rows = query.data?.matches.data ?? [];
  const changeSize = (next: CatalogPageSize) => {
    setPage(1);
    onPerPage(next);
  };

  return (
    <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
      {query.isLoading ? (
        <Skeleton className="m-4 h-24 bg-slate-200/60 dark:bg-slate-800/60" />
      ) : query.isError ? (
        <p role="alert" className="p-12 text-center font-bold text-amber-700 dark:text-amber-300">
          Possible matches could not be loaded. Try again.
        </p>
      ) : rows.length === 0 ? (
        <p className="p-12 text-center font-bold text-slate-900 dark:text-white">Nothing to review</p>
      ) : (
        <ul className="divide-y divide-slate-100 dark:divide-slate-800" aria-label="Possible matches">
          {rows.map((row) => (
            <MatchRow key={row.observation_id} row={row} />
          ))}
        </ul>
      )}
      {query.data && rows.length > 0 && (
        <CatalogPagination page={query.data.matches.current_page} lastPage={query.data.matches.last_page} total={query.data.matches.total} perPage={perPage} onPage={setPage} onPerPage={changeSize} />
      )}
    </div>
  );
}
