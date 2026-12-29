import type { ReactNode } from "react";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CATALOG_SEARCH_MAX, CATALOG_STATUSES } from "@/lib/catalog-filters";
import type { CatalogFilters, CatalogSource, CatalogStatusFilter } from "@/lib/types/admin-catalog";

const ALL_SOURCES = "all";

const SOURCE_OPTIONS: ReadonlyArray<{ value: CatalogSource; label: string }> = [
  { value: "NAFDAC", label: "NAFDAC" },
  { value: "Store", label: "Store scan" },
  { value: "Suggestions", label: "Suggestions file" },
  { value: "You", label: "You" },
];

const STATUS_LABELS = new Map<CatalogStatusFilter, string>([
  ["active", "Active"],
  ["archived", "Archived"],
  ["all", "All"],
]);

interface CatalogFiltersBarProps {
  filters: CatalogFilters;
  searchInput: string;
  onSearchChange: (value: string) => void;
  onChange: (patch: Partial<CatalogFilters>) => void;
  actions?: ReactNode;
}

export function CatalogFiltersBar({ filters, searchInput, onSearchChange, onChange, actions }: CatalogFiltersBarProps) {
  return (
    <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
      <div className="relative w-full sm:max-w-sm">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <Input
          aria-label="Search the catalog"
          placeholder="Search name, ingredient, barcode or NAFDAC number"
          className="pl-10"
          maxLength={CATALOG_SEARCH_MAX}
          value={searchInput}
          onChange={(event) => onSearchChange(event.target.value)}
        />
      </div>
      <Select value={filters.status} onValueChange={(value) => onChange({ status: CATALOG_STATUSES.find((s) => s === value) ?? "active" })}>
        <SelectTrigger aria-label="Status" className="w-full sm:w-40">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {CATALOG_STATUSES.map((status) => (
            <SelectItem key={status} value={status}>
              {STATUS_LABELS.get(status)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select
        value={filters.source || ALL_SOURCES}
        onValueChange={(value) => onChange({ source: SOURCE_OPTIONS.find((o) => o.value === value)?.value ?? "" })}
      >
        <SelectTrigger aria-label="Source" className="w-full sm:w-48">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL_SOURCES}>All sources</SelectItem>
          {SOURCE_OPTIONS.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {actions}
    </div>
  );
}
