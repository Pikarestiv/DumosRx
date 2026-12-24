import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { SERVER_FAULT_MESSAGE } from "@/lib/api/base-client";

export function CatalogSkeleton() {
  return (
    <div className="space-y-3 p-4" aria-busy="true" aria-label="Loading catalog">
      {Array.from({ length: 8 }, (_, i) => (
        <Skeleton key={i} className="h-14 w-full bg-slate-200/60 dark:bg-slate-800/60" />
      ))}
    </div>
  );
}

export function CatalogEmpty() {
  return (
    <div className="p-12 text-center">
      <p className="font-bold text-slate-900 dark:text-white">No products match these filters</p>
      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Clear a filter or change the search.</p>
    </div>
  );
}

export function CatalogEmptyCatalog({ onOpenPanel }: { onOpenPanel: () => void }) {
  return (
    <div className="p-12 text-center">
      <p className="font-bold text-slate-900 dark:text-white">The catalog is empty. Import the NAFDAC list and refresh from your stores to fill it.</p>
      <Button className="mt-4" onClick={onOpenPanel}>
        Open Catalog data
      </Button>
    </div>
  );
}

const messageFor = (status: number | undefined) => {
  if (status === 403) return "You do not have access to this page.";
  if (status === 422) return "That filter could not be applied. Change it and try again.";
  return SERVER_FAULT_MESSAGE;
};

export function CatalogError({ status, onRetry }: { status?: number; onRetry: () => void }) {
  return (
    <div role="alert" className="p-12 text-center">
      <p className="font-bold text-amber-700 dark:text-amber-300">{messageFor(status)}</p>
      <Button variant="outline" className="mt-4" onClick={onRetry}>
        Retry
      </Button>
    </div>
  );
}
