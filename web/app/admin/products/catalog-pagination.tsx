import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";

interface CatalogPaginationProps {
  page: number;
  lastPage: number;
  total: number;
  onPage: (page: number) => void;
}

export function CatalogPagination({ page, lastPage, total, onPage }: CatalogPaginationProps) {
  return (
    <div className="flex items-center justify-between border-t border-slate-100 p-4 dark:border-slate-800">
      <p className="text-xs font-bold uppercase tracking-widest text-slate-500">
        Page {page} of {lastPage} · {total.toLocaleString()} families
      </p>
      <div className="flex gap-2">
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
