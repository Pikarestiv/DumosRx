import { StoreRowActions } from "@/components/admin/stores/store-row-actions";
import { adminStoreDetailPath } from "@/lib/admin-routes";
import { lastSyncLines, planLines, salesLines, TONE_CLASSES } from "@/lib/admin/store-row-format";
import { cn } from "@/lib/utils";
import type { AdminStoreSummary } from "@/lib/types/admin";
import { StoreFlags, StoreNameLink, SyncTime } from "./store-list-cells";
import { StoreStatusChip } from "./store-status-chip";
import { useStoreRowPermissions, type StoreListRowProps } from "./store-list-table";

const lowerFirst = (text: string) => `${text.charAt(0).toLowerCase()}${text.slice(1)}`;

const syncedText = (primary: string) => {
  if (primary === "Not checked yet") return primary;
  if (primary === "Never") return "Never synced";
  return `Synced ${lowerFirst(primary)}`;
};

function CardSync({ row, now }: { row: AdminStoreSummary; now: Date }) {
  const { primary, exact } = lastSyncLines(row, now);
  return <SyncTime text={syncedText(primary)} exact={exact} className="text-sm text-slate-500 dark:text-slate-400" />;
}

function CardMoney({ row }: { row: AdminStoreSummary }) {
  const { amount, detail } = salesLines(row);
  if (!detail && amount === "None yet") return <span className="font-semibold text-slate-500 dark:text-slate-400">No sales yet</span>;
  if (!detail && amount === "Not known yet") return <span className="text-slate-500 dark:text-slate-400">{amount}</span>;
  return (
    <span className="text-slate-500 dark:text-slate-400">
      <span className="font-semibold text-slate-900 dark:text-white">{amount}</span> in 30 days
    </span>
  );
}

function CardPlan({ row, now }: { row: AdminStoreSummary; now: Date }) {
  const { name, detail } = planLines(row, now);
  if (!detail) return <span className="text-slate-500 dark:text-slate-400">{name}</span>;
  const text = row.subscription?.is_trial ? `Trial ${lowerFirst(detail.text)}` : detail.text;
  return <span className={cn("text-right", TONE_CLASSES.get(detail.tone))}>{text}</span>;
}

export function StoreListCards({ storeList, pendingStoreId, router, ...actions }: StoreListRowProps & { storeList: AdminStoreSummary[] }) {
  const permissions = useStoreRowPermissions();
  const now = new Date();
  const openStore = (store: AdminStoreSummary) => router.push(adminStoreDetailPath(store.id));

  return (
    <ul aria-label="Stores" className="divide-y divide-slate-200 dark:divide-slate-800">
      {storeList.map((store) => (
        <li key={store.id} className="space-y-2 p-4">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-lg">
                <StoreNameLink row={store} onOpen={() => openStore(store)} />
                <StoreFlags row={store} />
              </div>
              <p className="text-sm text-slate-500 dark:text-slate-400">{[store.location, store.owner].filter(Boolean).join(" · ")}</p>
            </div>
            <StoreRowActions store={store} {...permissions} pendingStoreId={pendingStoreId} router={router} {...actions} triggerClassName="h-11 w-11" />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <StoreStatusChip row={store} />
            <CardSync row={store} now={now} />
          </div>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            {permissions.isSuperAdmin ? <CardMoney row={store} /> : <span />}
            <CardPlan row={store} now={now} />
          </div>
        </li>
      ))}
    </ul>
  );
}
