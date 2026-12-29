import { useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import type { StoreListFilters } from "@/lib/admin/store-list-filters";
import type { AccountManagerCandidate } from "@/lib/api/admin-hooks-stores";
import { StoreListFilterSelects, StoreListSortSelect } from "./store-list-selects";

type FilterPatch = Partial<Omit<StoreListFilters, "page">>;

interface StoreListFilterSheetProps {
  filters: StoreListFilters;
  statusCounts: Record<string, number> | undefined;
  managers: AccountManagerCandidate[] | null;
  onApply: (patch: FilterPatch) => void;
}

export function StoreListFilterSheet({ filters, statusCounts, managers, onApply }: StoreListFilterSheetProps) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(filters);
  const active = [filters.status, filters.plan, filters.manager].filter(Boolean).length;

  const openSheet = () => {
    setDraft(filters);
    setOpen(true);
  };

  const apply = () => {
    onApply({ status: draft.status, plan: draft.plan, manager: draft.manager, sort: draft.sort });
    setOpen(false);
  };

  return (
    <>
      <Button
        variant="outline"
        size="icon"
        className="relative h-11 w-11 shrink-0 md:hidden"
        aria-label={active ? `Filters, ${active} on` : "Filters"}
        onClick={openSheet}
      >
        <SlidersHorizontal className="h-4 w-4" aria-hidden />
        {active > 0 && (
          <span aria-hidden className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-indigo-600 text-xs font-semibold text-white">
            {active}
          </span>
        )}
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="bottom" className="rounded-t-3xl bg-background/95 backdrop-blur-sm">
          <SheetHeader>
            <SheetTitle className="font-serif text-xl">Filter stores</SheetTitle>
            <SheetDescription>Choose what to show, then tap Show stores.</SheetDescription>
          </SheetHeader>
          <div className="flex flex-col gap-3 px-4">
            <StoreListFilterSelects
              filters={draft}
              statusCounts={statusCounts}
              managers={managers}
              onChange={(patch) => setDraft((current) => ({ ...current, ...patch }))}
              triggerClassName="h-11"
            />
            <StoreListSortSelect value={draft.sort} onChange={(sort) => setDraft((current) => ({ ...current, sort }))} className="h-11" />
          </div>
          <SheetFooter>
            <Button className="h-11 bg-indigo-600 hover:bg-indigo-700" onClick={apply}>
              Show stores
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>
    </>
  );
}
