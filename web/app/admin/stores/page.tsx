"use client";

import { useEffect, useState } from "react";
import { ShieldAlert } from "lucide-react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useAccountManagerCandidates, useAdminStores } from "@/lib/api/admin-hooks-stores";
import { StoreListTable } from "@/components/admin/stores/list/store-list-table";
import { StorePagination } from "@/components/admin/stores/store-pagination";
import { StoreDialogHost } from "@/components/admin/stores/store-dialog-host";
import { StoreListHeader } from "@/components/admin/stores/list/store-list-header";
import { StoreListTabs } from "@/components/admin/stores/list/store-list-tabs";
import { StoreListToolbar } from "@/components/admin/stores/list/store-list-toolbar";
import { StoreListCards } from "@/components/admin/stores/list/store-list-cards";
import { StoreListFilterSheet } from "@/components/admin/stores/list/store-list-filter-sheet";
import { StoreListPhoneTotals } from "@/components/admin/stores/list/store-list-totals";
import { StoreListEmpty } from "@/components/admin/stores/list/store-list-cells";
import { useAdminAuthStore, checkHasPermission, checkIsSuperAdmin } from "@/lib/store/use-admin-auth-store";
import { useStoreActions } from "@/hooks/use-store-actions";
import { useStoreListFilters } from "@/hooks/use-store-list-filters";
import { listExportError } from "@/lib/admin-list-export";
import { exportAllStores } from "@/lib/admin-store-export";
import { AdminSkeleton } from "@/components/admin/admin-skeleton";
import type { StoreListTab } from "@/lib/admin/store-list-filters";

const TABS_WITHOUT_TOTALS = new Set<StoreListTab>(["test", "archived"]);

export default function StoresManagement() {
  const router = useRouter();
  const { user } = useAdminAuthStore();
  const canRegisterStore = checkHasPermission(user, "create_accounts");
  const isSuperAdmin = checkIsSuperAdmin(user?.role);
  const [isExporting, setIsExporting] = useState(false);
  const { filters, searchInput, setSearchInput, setFilters, setPage } = useStoreListFilters();

  const { data: response, isLoading, isFetching, isPlaceholderData, error, refetch } = useAdminStores(filters);
  const { data: managers } = useAccountManagerCandidates({ enabled: isSuperAdmin });
  const actions = useStoreActions(() => void refetch());

  const storeList = response?.data ?? [];
  const meta = response?.meta;
  const totals = isSuperAdmin && !isPlaceholderData && !TABS_WITHOUT_TOTALS.has(filters.tab) ? meta?.totals : undefined;
  const lastPage = isPlaceholderData ? undefined : meta?.last_page;

  useEffect(() => {
    if (lastPage && filters.page > lastPage) setPage(lastPage);
  }, [lastPage, filters.page, setPage]);
  const managerOptions = isSuperAdmin ? (managers?.data ?? []) : null;

  const handleExport = async () => {
    setIsExporting(true);
    try {
      const count = await exportAllStores(filters);
      if (count === 0) toast.error("Nothing to export yet", { description: "No store matches these filters." });
    } catch (exportError) {
      toast.error(listExportError(exportError));
    } finally {
      setIsExporting(false);
    }
  };

  if (isLoading && !response) {
    return <AdminSkeleton />;
  }

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <StoreListHeader
        meta={meta}
        tab={filters.tab}
        canExport={isSuperAdmin}
        canRegister={canRegisterStore}
        isExporting={isExporting}
        onExport={() => void handleExport()}
        onRegister={() => router.push("/admin/stores/new")}
      />
      <StoreListTabs value={filters.tab} counts={meta?.tab_counts} onChange={(tab) => setFilters({ tab })}>
        <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <StoreListToolbar
            filters={filters}
            searchInput={searchInput}
            onSearchChange={setSearchInput}
            onChange={setFilters}
            statusCounts={meta?.status_counts}
            managers={managerOptions}
            total={meta?.total}
            isFetching={isFetching}
            phoneFilters={
              <StoreListFilterSheet filters={filters} statusCounts={meta?.status_counts} managers={managerOptions} onApply={setFilters} />
            }
          />

          <div className="min-h-[400px] overflow-x-auto">
            {error ? (
              <div role="alert" className="flex flex-col items-center justify-center gap-4 py-20">
                <ShieldAlert className="h-10 w-10 text-rose-500" aria-hidden />
                <p className="font-bold text-rose-600 dark:text-rose-400">The stores could not be loaded.</p>
                <Button onClick={() => void refetch()} variant="outline">
                  Retry
                </Button>
              </div>
            ) : storeList.length === 0 ? (
              <StoreListEmpty />
            ) : (
              <>
                {totals && <div className="border-b border-slate-200 p-4 md:hidden dark:border-slate-800"><StoreListPhoneTotals totals={totals} /></div>}
                <div className="md:hidden">
                  <StoreListCards storeList={storeList} {...actions.handlers} pendingStoreId={actions.pendingStoreId} router={router} />
                </div>
                <div className="hidden md:block">
                  <StoreListTable storeList={storeList} totals={totals} {...actions.handlers} pendingStoreId={actions.pendingStoreId} router={router} />
                </div>
              </>
            )}
          </div>

          {meta && (
            <StorePagination
              meta={meta}
              onPageChange={(page) => {
                if (page >= 1 && page <= meta.last_page) setPage(page);
              }}
            />
          )}
        </div>
      </StoreListTabs>

      <StoreDialogHost {...actions.dialogHost} />
    </div>
  );
}
