"use client";

import { Suspense } from "react";
import {
  checkIsSuperAdmin,
  useAdminAuthStore,
} from "@/lib/store/use-admin-auth-store";
import {
  useAdminCatalogList,
  useAdminCatalogMissingCounts,
} from "@/lib/hooks/use-admin-catalog";
import { CatalogFiltersBar } from "./catalog-filters";
import { CatalogPagination } from "./catalog-pagination";
import { CatalogEmpty, CatalogError, CatalogSkeleton } from "./catalog-states";
import { CatalogTable } from "./catalog-table";
import { MissingCards } from "./missing-cards";
import { useCatalogFilters } from "./use-catalog-filters";

const errorStatus = (error: unknown): number | undefined =>
  (error as { response?: { status?: number } } | null)?.response?.status;

function CatalogView() {
  const { filters, searchInput, setSearchInput, setFilters, openFamily } =
    useCatalogFilters();
  const list = useAdminCatalogList(filters);
  const counts = useAdminCatalogMissingCounts();
  const rows = list.data?.data ?? [];

  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div>
        <h1 className="text-4xl font-extrabold tracking-tight font-serif text-slate-900 dark:text-white">
          Global Products
        </h1>
        <p className="mt-1 font-medium text-slate-500 dark:text-slate-400">
          The platform catalog of product families and their variants
        </p>
      </div>

      <MissingCards
        counts={counts.data}
        active={filters.missing}
        onSelect={(missing) => setFilters({ missing })}
      />

      <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <CatalogFiltersBar
          filters={filters}
          searchInput={searchInput}
          onSearchChange={setSearchInput}
          onChange={setFilters}
        />
        <div
          data-testid="catalog-results"
          aria-busy={list.isPlaceholderData}
          className={
            list.isPlaceholderData
              ? "opacity-50 transition-opacity"
              : "transition-opacity"
          }
        >
          {list.isError ? (
            <CatalogError
              status={errorStatus(list.error)}
              onRetry={() => void list.refetch()}
            />
          ) : list.isLoading ? (
            <CatalogSkeleton />
          ) : rows.length === 0 ? (
            <CatalogEmpty />
          ) : (
            <CatalogTable rows={rows} onOpen={openFamily} />
          )}
        </div>
        {list.data && list.data.last_page > 0 && rows.length > 0 && (
          <CatalogPagination
            page={list.data.current_page}
            lastPage={list.data.last_page}
            total={list.data.total}
            onPage={(page) => setFilters({ page })}
          />
        )}
      </div>
    </div>
  );
}

export default function GlobalProductsCatalogPage() {
  const user = useAdminAuthStore((state) => state.user);
  if (!checkIsSuperAdmin(user?.role)) return null;
  return (
    <Suspense fallback={<CatalogSkeleton />}>
      <CatalogView />
    </Suspense>
  );
}
