import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CATALOG_PAGE_SIZES } from "@/lib/catalog-filters";
import type { CatalogPageSize } from "@/lib/types/admin-catalog";

interface CatalogPaginationProps {
  page: number;
  lastPage: number;
  total: number;
  perPage: CatalogPageSize;
  noun?: string;
  onPage: (page: number) => void;
  onPerPage: (perPage: CatalogPageSize) => void;
}

export function CatalogPagination({ page, lastPage, total, perPage, noun = "families", onPage, onPerPage }: CatalogPaginationProps) {
  return (
    <div className="flex flex-col gap-3 border-t border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
      <p className="text-xs font-bold uppercase tracking-widest text-slate-500">
        Page {page} of {lastPage} · {total.toLocaleString()} {noun}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Select value={String(perPage)} onValueChange={(value) => onPerPage(Number(value) as CatalogPageSize)}>
          <SelectTrigger aria-label="Rows per page" className="w-28">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {CATALOG_PAGE_SIZES.map((size) => (
              <SelectItem key={size} value={String(size)}>
                Show {size}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          <ChevronLeft className="mr-1 h-4 w-4" />
          Previous
        </Button>
        <Button variant="outline" size="sm" disabled={page >= lastPage} onClick={() => onPage(page + 1)}>
          Next
          <ChevronRight className="ml-1 h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}
