import type { ReactNode } from "react";
import { Loader2, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { STORE_LIST_SEARCH_MAX, type StoreListFilters } from "@/lib/admin/store-list-filters";
import type { AccountManagerCandidate } from "@/lib/api/admin-hooks-stores";
import { StoreListFilterSelects, StoreListSortSelect } from "./store-list-selects";

interface StoreListToolbarProps {
  filters: StoreListFilters;
  searchInput: string;
  onSearchChange: (value: string) => void;
  onChange: (patch: Partial<Omit<StoreListFilters, "page">>) => void;
  statusCounts: Record<string, number> | undefined;
  managers: AccountManagerCandidate[] | null;
  total: number | undefined;
  isFetching: boolean;
  phoneFilters?: ReactNode;
}

export function StoreListToolbar({ filters, searchInput, onSearchChange, onChange, statusCounts, managers, total, isFetching, phoneFilters }: StoreListToolbarProps) {
  return (
    <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 p-4 dark:border-slate-800">
      <div className="relative min-w-0 flex-1 md:max-w-md">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
        <Input
          type="search"
          aria-label="Search stores"
          placeholder="Store, town, owner, phone or device ID"
          className="h-11 pl-10"
          maxLength={STORE_LIST_SEARCH_MAX}
          value={searchInput}
          onChange={(event) => onSearchChange(event.target.value)}
        />
      </div>
      {phoneFilters}
      <div className="hidden flex-wrap items-center gap-3 md:flex">
        <StoreListFilterSelects filters={filters} statusCounts={statusCounts} managers={managers} onChange={onChange} triggerClassName="h-11" />
      </div>
      <div className="ml-auto hidden items-center gap-2 md:flex">
        {isFetching && <Loader2 className="h-4 w-4 animate-spin text-indigo-500" aria-hidden />}
        <span className="text-sm text-slate-500 dark:text-slate-400">Sort</span>
        <StoreListSortSelect value={filters.sort} onChange={(sort) => onChange({ sort })} className="h-11" />
      </div>
      <p className="sr-only" aria-live="polite">
        {total === undefined ? "" : `${total.toLocaleString()} ${total === 1 ? "store" : "stores"} found`}
      </p>
    </div>
  );
}
