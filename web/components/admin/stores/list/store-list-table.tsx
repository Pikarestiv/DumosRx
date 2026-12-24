import { Store as StoreIcon } from "lucide-react";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { StoreRowActions, type StoreRowActionHandlers } from "@/components/admin/stores/store-row-actions";
import { adminStoreDetailPath } from "@/lib/admin-routes";
import { salesLines, stockLines } from "@/lib/admin/store-row-format";
import { useAdminAuthStore, checkIsSuperAdmin, checkHasPermission } from "@/lib/store/use-admin-auth-store";
import type { AdminStoreListTotals, AdminStoreSummary } from "@/lib/types/admin";
import type { AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { FigureCell, LastSyncCell, OwnerCell, PlanCell, StoreCell } from "./store-list-cells";
import { StoreStatusChip } from "./store-status-chip";
import { CurrencyLines, totalsLabel } from "./store-list-totals";

export interface StoreListRowProps extends StoreRowActionHandlers {
  pendingStoreId: string | null;
  router: AppRouterInstance;
}

interface StoreListTableProps extends StoreListRowProps {
  storeList: AdminStoreSummary[];
  isLoading: boolean;
  totals?: AdminStoreListTotals | null;
}

export function useStoreRowPermissions() {
  const { user } = useAdminAuthStore();
  return {
    isSuperAdmin: checkIsSuperAdmin(user?.role),
    canGrantTrials: checkHasPermission(user, "grant_trials"),
    canImpersonate: checkHasPermission(user, "impersonate_store"),
    canManageAccountStatus: checkHasPermission(user, "manage_account_status"),
  };
}

const HEAD = "h-12 text-sm font-medium text-slate-500 dark:text-slate-400";
const WIDE_ONLY = "hidden xl:table-cell";

export function StoreListTable({ storeList, isLoading, totals, pendingStoreId, router, ...actions }: StoreListTableProps) {
  const permissions = useStoreRowPermissions();
  const showMoney = permissions.isSuperAdmin;
  const now = new Date();
  const openStore = (store: AdminStoreSummary) => router.push(adminStoreDetailPath(store.id));

  return (
    <Table>
      <TableHeader>
        <TableRow className="border-slate-200 hover:bg-transparent dark:border-slate-800">
          <TableHead scope="col" className={`${HEAD} pl-6`}>Store</TableHead>
          <TableHead scope="col" className={`${HEAD} ${WIDE_ONLY}`}>Owner</TableHead>
          <TableHead scope="col" className={HEAD}>Status</TableHead>
          {showMoney && <TableHead scope="col" className={`${HEAD} text-right`}>Sales, 30 days</TableHead>}
          {showMoney && <TableHead scope="col" className={`${HEAD} text-right`}>Stock at cost</TableHead>}
          <TableHead scope="col" className={`${HEAD} ${WIDE_ONLY}`}>Last sync</TableHead>
          <TableHead scope="col" className={HEAD}>Plan</TableHead>
          <TableHead scope="col" className="h-12 w-14">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {storeList.map((store) => {
          const sales = salesLines(store);
          const stock = stockLines(store);
          return (
            <TableRow
              key={store.id}
              className="cursor-pointer border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50"
              onClick={() => openStore(store)}
            >
              <TableCell className="py-4 pl-6 align-top">
                <StoreCell row={store} onOpen={() => openStore(store)} />
              </TableCell>
              <TableCell className={`py-4 align-top ${WIDE_ONLY}`}>
                <OwnerCell row={store} />
              </TableCell>
              <TableCell className="py-4 align-top">
                <StoreStatusChip row={store} />
                <div className="mt-1 xl:hidden">
                  <LastSyncCell row={store} now={now} />
                </div>
              </TableCell>
              {showMoney && (
                <TableCell className="py-4 align-top">
                  <FigureCell {...sales} />
                </TableCell>
              )}
              {showMoney && (
                <TableCell className="py-4 align-top">
                  <FigureCell {...stock} />
                </TableCell>
              )}
              <TableCell className={`py-4 align-top ${WIDE_ONLY}`}>
                <LastSyncCell row={store} now={now} />
              </TableCell>
              <TableCell className="py-4 align-top">
                <PlanCell row={store} now={now} />
              </TableCell>
              <TableCell className="py-4 pr-6 align-top" onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
                <StoreRowActions store={store} {...permissions} pendingStoreId={pendingStoreId} router={router} {...actions} />
              </TableCell>
            </TableRow>
          );
        })}
        {storeList.length === 0 && !isLoading && (
          <TableRow>
            <TableCell colSpan={8} className="py-20 text-center">
              <div className="flex flex-col items-center gap-2">
                <StoreIcon className="h-10 w-10 text-slate-300 dark:text-slate-700" aria-hidden />
                <p className="font-semibold text-slate-900 dark:text-white">No stores match these filters</p>
                <p className="text-sm text-slate-500 dark:text-slate-400">Clear a filter or change the search.</p>
              </div>
            </TableCell>
          </TableRow>
        )}
      </TableBody>
      {showMoney && totals && storeList.length > 0 && (
        <TableFooter className="border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-800/40">
          <TableRow className="hover:bg-transparent">
            <TableHead scope="row" className="py-4 pl-6 align-top font-normal text-slate-600 dark:text-slate-300">
              {totalsLabel(totals)}
            </TableHead>
            <TableCell className={WIDE_ONLY} />
            <TableCell />
            <TableCell className="py-4 text-right align-top">
              <CurrencyLines totals={totals.sales_30d_by_currency} />
            </TableCell>
            <TableCell className="py-4 text-right align-top">
              <CurrencyLines totals={totals.stock_at_cost_by_currency} />
            </TableCell>
            <TableCell className={WIDE_ONLY} />
            <TableCell />
            <TableCell />
          </TableRow>
        </TableFooter>
      )}
    </Table>
  );
}
