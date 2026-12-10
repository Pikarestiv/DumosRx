import { Button } from "@/components/ui/button";
import { WRAP_ROW, WRAP_ROW_TEXT } from "@/components/settings/shared/settings-card";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/lib/context/auth-context";
import { normalizeStoreType } from "@/lib/constants/store-types";
import { storeTypeOption } from "@/lib/store-type-switch";
import { RowActions, type RowMenuItem } from "@/components/settings/shared/row-actions";
import { isAccountOwnerRole } from "@/lib/constants/settings-tabs";
import type { FleetStore } from "@/lib/types/store";
import { branchSyncStatus } from "@/lib/branch-sync-status";

interface FleetListProps {
  stores: FleetStore[];
  isLoading: boolean;
  activeStoreId: string | null;
  onEdit: (store: FleetStore) => void;
  onDelete: (id: string, name: string) => void;
  onOpenSettings?: (store: FleetStore) => void;
}

function SyncStatus({ store }: { store: FleetStore }) {
  const { online, synced } = branchSyncStatus(store.last_sync_at, new Date());
  return (
    <span className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
      <span className={online ? "h-2 w-2 rounded-full bg-emerald-500" : "h-2 w-2 rounded-full bg-slate-400"} />
      <span className="font-medium text-foreground">{online ? "Online" : "Offline"}</span>
      <span>· {synced}</span>
    </span>
  );
}

export function FleetList({ stores, isLoading, activeStoreId, onEdit, onDelete, onOpenSettings }: FleetListProps) {
  const { user } = useAuth();
  const canManageFleet = isAccountOwnerRole(user?.role);

  if (isLoading && stores.length === 0) {
    return (
      <div className="space-y-3 px-5 py-5 sm:px-6">
        {Array.from({ length: 2 }).map((_, i) => (
          <Skeleton key={i} className="h-12 w-full" />
        ))}
      </div>
    );
  }

  if (stores.length === 0) {
    return <p className="px-5 py-6 text-sm text-muted-foreground sm:px-6">No branches yet.</p>;
  }

  return stores.map((store) => {
    const isThisDevice = store.id === activeStoreId;
    const type = storeTypeOption(normalizeStoreType(store.store_type));
    const address = store.address || store.location;
    const menu: RowMenuItem[] = [{ label: "Rename", onSelect: () => onEdit(store) }];
    if (!isThisDevice) menu.push({ label: "Delete", destructive: true, onSelect: () => onDelete(store.id, store.name) });

    return (
      <div key={store.id} className={`${WRAP_ROW} gap-4 px-5 py-4 sm:px-6`}>
        <div className={`${WRAP_ROW_TEXT} flex items-start gap-4`}>
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <type.icon className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">{store.name}</span>
            {isThisDevice && (
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                This device
              </span>
            )}
          </div>
          <p className="text-sm text-muted-foreground">
            {type.label} ·{" "}
            {address ? (
              address
            ) : canManageFleet ? (
              <button type="button" onClick={() => onEdit(store)} className="cursor-pointer font-medium text-primary hover:underline">
                + Add address
              </button>
            ) : (
              "No address"
            )}
          </p>
          <SyncStatus store={store} />
        </div>
        </div>
        {onOpenSettings && (
          <Button variant="outline" onClick={() => onOpenSettings(store)}>
            Open settings
          </Button>
        )}
        {canManageFleet && <RowActions name={store.name} menu={menu} />}
      </div>
    );
  });
}
