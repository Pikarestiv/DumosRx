import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { SectionCard } from "@/components/admin/stores/details/store-page-primitives";
import { StoreStatusChip } from "@/components/admin/stores/list/store-status-chip";
import { adminStoreDetailPath } from "@/lib/admin-routes";
import { titleCase } from "@/lib/admin/store-row-format";
import { userStoreSummary } from "@/lib/admin/user-row-format";
import { formatDateSafe } from "@/lib/utils/date-utils";
import type { AdminUserDetail, AdminUserDetailStore } from "@/lib/types/admin";

function planText(store: AdminUserDetailStore): string | null {
  if (!store.plan_name) return null;
  const name = `${titleCase(store.plan_name)}${store.plan_is_trial ? " trial" : ""}`;
  const date = formatDateSafe(store.plan_ends_at, "dd/MM/yyyy", "");
  if (!date) return name;
  return `${name}, ${store.plan_is_trial ? "ends" : "paid to"} ${date}`;
}

export function storeDetailLine(store: AdminUserDetailStore): string {
  const parts = [store.location, planText(store), store.staff_count == null ? null : `${store.staff_count} staff`].filter(Boolean);
  return parts.length ? `${parts.join(". ")}.` : "";
}

export function UserStoreCard({ user }: { user: AdminUserDetail }) {
  const stores: AdminUserDetailStore[] = user.stores?.length ? user.stores : user.store_id ? [{ id: user.store_id, name: user.store ?? "Store", status: null }] : [];
  if (stores.length === 0) return null;

  return (
    <SectionCard title={stores.length > 1 ? "Stores" : "Store"}>
      <ul className="divide-y divide-slate-100 dark:divide-slate-800">
        {stores.map((store) => (
          <li key={store.id}>
            <Link href={adminStoreDetailPath(store.id)} className="flex min-h-16 items-center gap-3 px-5 py-4 hover:bg-slate-50 sm:px-6 dark:hover:bg-slate-800/50">
              <span className="min-w-0 flex-1 space-y-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-slate-900 dark:text-white">{store.name}</span>
                  {store.status !== null && <StoreStatusChip row={userStoreSummary(store)} />}
                </span>
                {storeDetailLine(store) && <span className="block text-slate-500 dark:text-slate-400">{storeDetailLine(store)}</span>}
              </span>
              <ChevronRight className="h-5 w-5 shrink-0 text-slate-400" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </SectionCard>
  );
}
