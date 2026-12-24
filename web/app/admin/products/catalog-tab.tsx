"use client";

import { useState } from "react";
import { useAdminCatalogList, useAdminCatalogMissingCounts, useCatalogData } from "@/lib/hooks/use-admin-catalog";
import type { CatalogFamilyRow, CatalogFilters } from "@/lib/types/admin-catalog";
import { CatalogFiltersBar } from "./catalog-filters";
import { CatalogPagination } from "./catalog-pagination";
import { CatalogExportButton } from "./export-dialog";
import { CatalogEmpty, CatalogEmptyCatalog, CatalogError, CatalogSkeleton } from "./catalog-states";
import { CatalogTable } from "./catalog-table";
import { MissingCards } from "./missing-cards";
import { SelectionBar } from "./selection-bar";

const errorStatus = (error: unknown): number | undefined =>
  (error as { response?: { status?: number } } | null)?.response?.status;

interface CatalogTabProps {
  filters: CatalogFilters;
  searchInput: string;
  onSearchChange: (value: string) => void;
  onFilters: (patch: Partial<CatalogFilters>) => void;
  onOpen: (id: string) => void;
  onOpenPanel: () => void;
}

export function CatalogTab({ filters, searchInput, onSearchChange, onFilters, onOpen, onOpenPanel }: CatalogTabProps) {
  const list = useAdminCatalogList(filters);
  const counts = useAdminCatalogMissingCounts();
  const catalogData = useCatalogData();
  const rows = list.data?.data ?? [];
  const filtersActive = Boolean(filters.search || filters.missing || filters.source) || filters.status !== "active";
  const missing = counts.data;
  const listSaysEmpty =
    list.data?.total === 0 && Boolean(missing) && missing?.category === 0 && missing?.barcode === 0 && missing?.nafdac === 0 && missing?.details === 0;
  const catalogEmpty = !filtersActive && (catalogData.data ? catalogData.data.counts.families === 0 : catalogData.isError && listSaysEmpty);
  const [selected, setSelected] = useState<ReadonlyMap<string, string>>(new Map());

  const toggle = (row: CatalogFamilyRow) =>
    setSelected((current) => {
      const next = new Map(current);
      if (!next.delete(row.id)) next.set(row.id, row.brand ?? "Unnamed product");
      return next;
    });

  return (
    <div className="space-y-8">
      <MissingCards counts={counts.data} active={filters.missing} onSelect={(missing) => onFilters({ missing })} />

      <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <CatalogFiltersBar
          filters={filters}
          searchInput={searchInput}
          onSearchChange={onSearchChange}
          onChange={onFilters}
          actions={<CatalogExportButton filters={filters} total={list.data?.total} />}
        />
        <SelectionBar selected={selected} onClear={() => setSelected(new Map())} />
        <div
          data-testid="catalog-results"
          aria-busy={list.isPlaceholderData}
          className={list.isPlaceholderData ? "opacity-50 transition-opacity" : "transition-opacity"}
        >
          {list.isError ? (
            <CatalogError status={errorStatus(list.error)} onRetry={() => void list.refetch()} />
          ) : list.isLoading ? (
            <CatalogSkeleton />
          ) : rows.length === 0 ? (
            catalogEmpty ? <CatalogEmptyCatalog onOpenPanel={onOpenPanel} /> : <CatalogEmpty />
          ) : (
            <CatalogTable rows={rows} onOpen={onOpen} selected={selected} onToggle={toggle} />
          )}
        </div>
        {list.data && list.data.last_page > 0 && rows.length > 0 && (
          <CatalogPagination
            page={list.data.current_page}
            lastPage={list.data.last_page}
            total={list.data.total}
            perPage={filters.perPage}
            onPage={(page) => onFilters({ page })}
            onPerPage={(perPage) => onFilters({ perPage })}
          />
        )}
      </div>
    </div>
  );
}
