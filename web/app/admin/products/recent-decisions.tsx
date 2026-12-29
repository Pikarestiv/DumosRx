"use client";

import { useEffect } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { checkIsSuperAdmin, useAdminAuthStore } from "@/lib/store/use-admin-auth-store";
import { useAdminCatalogRecentDecisions } from "@/lib/hooks/use-admin-catalog";
import type { CatalogPageSize } from "@/lib/types/admin-catalog";
import { CatalogPagination } from "./catalog-pagination";
import { CatalogError } from "./catalog-states";
import { DecisionEntry } from "./decision-entry";
import { useDecisionUndo } from "./use-decision-undo";

interface RecentDecisionsProps {
  page: number;
  onPage: (page: number) => void;
  perPage: CatalogPageSize;
  onPerPage: (perPage: CatalogPageSize) => void;
}

export function RecentDecisions({ page, onPage, perPage, onPerPage }: RecentDecisionsProps) {
  const query = useAdminCatalogRecentDecisions(page, perPage);
  const canManage = checkIsSuperAdmin(useAdminAuthStore((state) => state.user?.role));
  const { busy, undo } = useDecisionUndo();
  const meta = query.data?.meta;
  const entries = query.data?.data ?? [];
  const stale = Boolean(meta) && !query.isPlaceholderData && page > Math.max(1, meta?.last_page ?? 1);
  const status = (query.error as { response?: { status?: number } } | null)?.response?.status;

  useEffect(() => {
    if (stale && meta) onPage(Math.max(1, meta.last_page));
  }, [stale, meta, onPage]);

  return (
    <div className="overflow-clip rounded-3xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
      {query.isLoading ? (
        <div className="space-y-3 p-4" aria-busy="true" aria-label="Loading recent decisions">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-16 w-full bg-slate-200/60 dark:bg-slate-800/60" />
          ))}
        </div>
      ) : query.isError ? (
        <CatalogError status={status} onRetry={() => void query.refetch()} />
      ) : (meta?.total ?? 0) === 0 ? (
        <p className="p-12 text-center font-bold text-slate-900 dark:text-white">No decisions yet.</p>
      ) : (
        <ul className="divide-y divide-slate-100 dark:divide-slate-800" aria-label="Recent decisions">
          {entries.map((entry) => (
            <DecisionEntry key={entry.key} entry={entry} canUndo={canManage} busy={busy} onUndo={(target) => void undo(target)} />
          ))}
        </ul>
      )}
      {meta && meta.total > 0 && !stale && (
        <CatalogPagination page={meta.page} lastPage={meta.last_page} total={meta.total} perPage={perPage} noun="changes" onPage={onPage} onPerPage={onPerPage} />
      )}
    </div>
  );
}
