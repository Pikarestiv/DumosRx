import { Download, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { AdminStoreListMeta } from "@/lib/types/admin";
import type { StoreListTab } from "@/lib/admin/store-list-filters";

const plural = (count: number, noun: string) => `${count.toLocaleString()} ${noun}${count === 1 ? "" : "s"}`;

export function storeListSubtitle(meta: AdminStoreListMeta | undefined, tab: StoreListTab): string {
  if (!meta) return "";
  const stores = plural(meta.tab_counts?.all ?? meta.total, "store");
  const lead = tab !== "all" || meta.owner_count === undefined ? stores : `${stores} with ${plural(meta.owner_count, "owner")}`;
  return `${lead}. Test stores are left out of every total.`;
}

interface StoreListHeaderProps {
  meta: AdminStoreListMeta | undefined;
  tab: StoreListTab;
  canExport: boolean;
  canRegister: boolean;
  isExporting: boolean;
  onExport: () => void;
  onRegister: () => void;
}

export function StoreListHeader({ meta, tab, canExport, canRegister, isExporting, onExport, onRegister }: StoreListHeaderProps) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div>
        <h1 className="font-serif text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl dark:text-white">Stores</h1>
        <p className="mt-1 hidden text-slate-500 sm:block dark:text-slate-400">{storeListSubtitle(meta, tab)}</p>
      </div>
      <div className="flex shrink-0 items-center gap-3">
        {canExport && (
          <Button
            variant="outline"
            aria-label={isExporting ? "Exporting" : "Export"}
            className="h-11 w-11 p-0 sm:w-auto sm:px-4 dark:border-slate-800 dark:bg-slate-900"
            disabled={isExporting}
            onClick={onExport}
          >
            <Download className="h-4 w-4 sm:mr-2" aria-hidden />
            <span className="hidden sm:inline">{isExporting ? "Exporting…" : "Export"}</span>
          </Button>
        )}
        {canRegister && (
          <Button aria-label="Register store" className="h-11 w-11 bg-indigo-600 p-0 hover:bg-indigo-700 sm:w-auto sm:px-4" onClick={onRegister}>
            <Plus className="h-4 w-4 sm:mr-2" aria-hidden />
            <span className="hidden sm:inline">Register store</span>
          </Button>
        )}
      </div>
    </div>
  );
}
