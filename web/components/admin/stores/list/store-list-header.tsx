import { Download, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { AdminStoreListMeta } from "@/lib/types/admin";

const plural = (count: number, noun: string) => `${count.toLocaleString()} ${noun}${count === 1 ? "" : "s"}`;

export function storeListSubtitle(meta: AdminStoreListMeta | undefined): string {
  if (!meta) return "";
  const stores = plural(meta.total, "store");
  const lead = meta.owner_count === undefined ? stores : `${stores} with ${plural(meta.owner_count, "owner")}`;
  return `${lead}. Test stores are left out of every total.`;
}

interface StoreListHeaderProps {
  meta: AdminStoreListMeta | undefined;
  canExport: boolean;
  canRegister: boolean;
  isExporting: boolean;
  onExport: () => void;
  onRegister: () => void;
}

export function StoreListHeader({ meta, canExport, canRegister, isExporting, onExport, onRegister }: StoreListHeaderProps) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div>
        <h1 className="font-serif text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl dark:text-white">Stores</h1>
        <p className="mt-1 text-slate-500 dark:text-slate-400">{storeListSubtitle(meta)}</p>
      </div>
      <div className="flex shrink-0 items-center gap-3">
        {canExport && (
          <Button variant="outline" className="dark:border-slate-800 dark:bg-slate-900" disabled={isExporting} onClick={onExport}>
            <Download className="mr-2 h-4 w-4" aria-hidden />
            {isExporting ? "Exporting…" : "Export"}
          </Button>
        )}
        {canRegister && (
          <Button className="bg-indigo-600 hover:bg-indigo-700" onClick={onRegister}>
            <Plus className="mr-2 h-4 w-4" aria-hidden />
            Register store
          </Button>
        )}
      </div>
    </div>
  );
}
